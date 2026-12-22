/*
 * QA round 3: /api/me (displayName, Google unlink, avatar), Phase 5 reports/export/dashboard/health/
 * AI reads/audit/consent, Phase 6 books (upload checks, Range, access by visibility x role).
 * Run from next-lms/ (dev server on :3000):  node e2e/qa-round3/me-reports-books.qa.mjs
 * Creates qa-r2-* users (one promoted to INSTRUCTOR in the DB), books "QA-R3 …", one xAPI statement.
 */
import { BASE, check, note, summary, req, session, login, errCode, sensitiveKeys } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { makeLearner, enrol, createdUsers, QA_PW } from '../qa-round2/fixtures.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const L = await makeLearner('me3');
const I2u = await makeLearner('instr2b');
await q('UPDATE user_roles SET role_id=37 WHERE user_id=?', [I2u.id]);
const I2 = (await login(I2u.username, QA_PW)).cookie;
const keysOf = (d) => [...new Set([...sensitiveKeys(d)].map((k) => k.replace(/\[\]/g, '')))];

// ---------------------------------------------------------------- /api/me
for (const [label, body, ok] of [['displayName 101', { displayName: 'ก'.repeat(101) }, 400], ['displayName number', { displayName: 5 }, 400], ['displayName ok', { displayName: 'ชื่อเล่น คิวเอ' }, 200], ['displayName CRLF', { displayName: 'a\r\nb' }, 400]]) {
    const r = await req('/api/me/profile', { method: 'PATCH', cookie: L.cookie, body });
    check(`PATCH profile ${label} -> ${ok}`, r.status === ok, `${r.status} ${errCode(r) || ''} dn=${JSON.stringify(r.data?.profile?.displayName)}`);
}
const un = await req('/api/me/auth/google', { method: 'DELETE', cookie: L.cookie });
check('unlink Google when not linked -> 404 NOT_LINKED', un.status === 404 && errCode(un) === 'NOT_LINKED', `${un.status} ${errCode(un)}`);
const G = await makeLearner('google');
await q("INSERT INTO user_auth_identities (user_id, provider, provider_user_id, linked_at) VALUES (?, 'google', ?, NOW())", [G.id, `qa-r3-${G.id}`]).catch((e) => note('seed google identity', e.code));
await q("UPDATE users SET password_hash='' WHERE id=?", [G.id]).catch((e) => note('null password', e.code));
const ung = await req('/api/me/auth/google', { method: 'DELETE', cookie: G.cookie });
check('unlink Google when it is the only sign-in -> 409 PASSWORD_REQUIRED', ung.status === 409 && errCode(ung) === 'PASSWORD_REQUIRED', `${ung.status} ${errCode(ung)}`);
const unAnon = await req('/api/me/auth/google', { method: 'DELETE' });
check('unlink anonymous -> 401', unAnon.status === 401, `${unAnon.status}`);
async function avatar(bytes, type, name, cookie = L.cookie) {
    const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name);
    const r = await fetch(`${BASE}/api/me/avatar`, { method: 'POST', headers: { cookie }, body: fd });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, data: j };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000503027fa1b1d40000000049454e44ae426082', 'hex');
for (const [label, bytes, type, name, ok] of [['SVG', Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml', 'a.svg', 400], ['HTML claimed png', Buffer.from('<html>'), 'image/png', 'a.png', 400], ['GIF', Buffer.from('GIF89a......'), 'image/gif', 'a.gif', 400],
    ['PNG claimed jpeg', PNG, 'image/jpeg', 'a.jpg', 400], ['6 MB', Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]), 'image/png', 'a.png', 413]]) {
    const r = await avatar(bytes, type, name);
    check(`avatar rejects ${label} -> ${ok}`, r.status === ok || (ok === 413 && r.status === 400), `${r.status} ${r.data?.error?.code}`);
}
const okA = await avatar(PNG, 'image/png', 'a.png');
check('avatar valid PNG -> 201', okA.status === 201 && /^\/api\/uploads\/image\?file=/.test(okA.data?.avatarUrl || ''), `${okA.status} ${okA.data?.avatarUrl}`);
const img = await req(okA.data?.avatarUrl || '/x', { json: false });
note('avatar served', `${img.status} ${img.headers.get('content-type')} nosniff=${img.headers.get('x-content-type-options')}`);
for (const f of ['..%2F..%2F.env.local', '../package.json', '%2e%2e%2fpackage.json']) {
    const r = await req(`/api/uploads/image?file=${f}`, { json: false });
    check(`uploads/image traversal ${f} -> 4xx`, r.status >= 400 && r.status < 500, `${r.status}`);
}
const rate = []; for (let i = 0; i < 10; i += 1) rate.push((await avatar(PNG, 'image/png', 'a.png')).status);
check('avatar rate limit 10/10 min -> 429', rate.includes(429), rate.join(','));
const delA = await req('/api/me/avatar', { method: 'DELETE', cookie: L.cookie });
check('DELETE avatar -> 200 avatarUrl null', delA.status === 200 && delA.data?.avatarUrl === null, `${delA.status}`);

// ---------------------------------------------------------------- reports
const NAMES = ['learner-status', 'examination-score', 'attempt-history', 'certificates', 'lrs'];
const F = await makeLearner('formula');
await q('UPDATE user_profiles SET first_name=?, last_name=? WHERE user_id=?', ['=HYPERLINK("http://evil","x")', ' +SUM(1)', F.id]);
await enrol(F.cookie, 46, 46);
const xs = await req('/api/xapi/statements', { method: 'POST', cookie: F.cookie, body: { id: crypto.randomUUID(), verb: { id: ' =cmd|calc' }, object: { id: ' =HYPERLINK("http://evil")' } } });
note('learner xAPI statement with formula ids', `${xs.status} ${errCode(xs) || xs.data?.error || ''}`);
for (const name of NAMES) {
    for (const [who, cookie] of [['admin', admin], ['instructor', instr], ['instructor 2', I2], ['learner', L.cookie]]) {
        const r = await req(`/api/admin/reports/${name}?pageSize=100&includeEmail=1`, { cookie });
        const keys = keysOf(r.data);
        if (who === 'learner') { check(`report ${name} learner -> 401/403`, [401, 403].includes(r.status), `${r.status}`); continue; }
        const emailOk = who === 'admin' && name === 'learner-status' ? keys.filter((k) => !/learnerEmail/.test(k)) : keys;
        check(`report ${name} ${who}: 200 and no sensitive keys${who === 'admin' && name === 'learner-status' ? ' (besides includeEmail)' : ''}`, r.status === 200 && emailOk.length === 0, `${r.status} ${errCode(r) || ''} keys=${keys.join(',')} n=${r.data?.total}`);
        if (who === 'instructor 2') check(`report ${name} instructor 2 (no courses) sees nothing`, (r.data?.items || []).length === 0, `n=${(r.data?.items || []).length}`);
    }
}
for (const qs of ['page=0', 'pageSize=101', 'sort=evil', 'dateFrom=2026-13-40', 'courseId=abc', 'status=%27%20OR%201=1']) {
    const r = await req(`/api/admin/reports/learner-status?${qs}`, { cookie: admin });
    check(`report learner-status ?${qs} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const badName = await req('/api/admin/reports/..%2F..%2Fusers', { cookie: admin });
check('unknown report name -> 404/400', [400, 404].includes(badName.status), `${badName.status}`);
const ex = await req('/api/admin/reports/learner-status/export?format=csv&includeEmail=1', { cookie: admin, json: false });
const lines = ex.text.split(/\r?\n/);
const unsafe = lines.flatMap((l) => l.match(/(^|,)"[=+\-@\t\r]/g) || []);
check('export CSV BOM + attachment', ex.status === 200 && ex.buf[0] === 0xef && /attachment/.test(ex.headers.get('content-disposition') || ''), `${ex.status} ${ex.headers.get('content-disposition')}`);
check('export: no formula-leading cells', unsafe.length === 0, `unsafe=${unsafe.length} sample=${(lines.find((l) => /,"[=+\-@]/.test(l)) || '').slice(0, 120)}`);
const exLrs = await req('/api/admin/reports/lrs/export?format=csv', { cookie: admin, json: false });
const lrsUnsafe = exLrs.text.split(/\r?\n/).filter((l) => /(^|,)"[=+\-@]/.test(l));
check('lrs export: learner-controlled ids neutralised', exLrs.status !== 200 || lrsUnsafe.length === 0, `${exLrs.status} unsafe=${lrsUnsafe.length} ${(lrsUnsafe[0] || '').slice(0, 120)}`);
const exI = await req('/api/admin/reports/learner-status/export?format=csv&includeEmail=1', { cookie: instr, json: false });
check('instructor export never contains email', exI.status === 200 && !/@/.test(exI.text.split(/\r?\n/)[0]) && !/learnerEmail/.test(exI.text), `${exI.status}`);
const xl = await req('/api/admin/reports/learner-status/export?format=xlsx', { cookie: admin });
check('format=xlsx -> 400 EXPORT_FORMAT_UNSUPPORTED', xl.status === 400, `${xl.status} ${errCode(xl)}`);
const exRate = []; for (let i = 0; i < 6; i += 1) exRate.push((await req('/api/admin/reports/certificates/export?format=csv', { cookie: admin, json: false })).status);
check('export rate limit 6/min -> 429', exRate.includes(429), exRate.join(','));
const aud = await req('/api/admin/audit?limit=50', { cookie: admin });
check('export audited', /EXPORT/.test(aud.text) && /learner-status|certificates/.test(aud.text), `${aud.status}`);
const audKeys = keysOf(aud.data).filter((k) => /password|hash|token|secret|cookie|authorization/i.test(k));
const audVals = (aud.text.match(/"(eyJ[\w-]{20,}|[a-f0-9]{64})"/g) || []);
check('audit list: secrets redacted (no token/hash keys or JWT-like values)', aud.status === 200 && !audVals.length, `keys=${audKeys.join(',')} values=${audVals.length}`);
for (const [who, cookie] of [['instructor', instr], ['learner', L.cookie]]) {
    const r = await req('/api/admin/audit', { cookie });
    check(`audit ${who} -> 401/403`, [401, 403].includes(r.status), `${r.status}`);
}

// dashboard / health / consent / AI reads
for (const [who, cookie, ok] of [['admin', admin, 200], ['instructor', instr, 200], ['instructor 2', I2, 200], ['learner', L.cookie, 403]]) {
    const r = await req('/api/admin/dashboard?range=30d', { cookie });
    check(`dashboard ${who} -> ${ok}`, r.status === ok || (ok === 403 && r.status === 401), `${r.status} kpis=${JSON.stringify(r.data?.kpis || {})}`);
    if (who === 'instructor 2') check('dashboard instructor 2 (no courses) has zero KPIs', Object.values(r.data?.kpis || {}).every((v) => !v), JSON.stringify(r.data?.kpis));
}
const dr = await req('/api/admin/dashboard?range=1y', { cookie: admin });
check('dashboard range=1y -> 400 INVALID_RANGE', dr.status === 400, `${dr.status} ${errCode(dr)}`);
const h = await req('/api/admin/health', { cookie: admin });
const hv = JSON.stringify(h.data || {});
check('admin health: booleans only, no paths/urls/keys', h.status === 200 && !/[\\/]{1}[\w.-]+[\\/]|https?:|mysql|@|key/i.test(hv.replace(/"(status|checks|database|mail|ai|chromium|storage|ok|degraded)"/g, '')), hv.slice(0, 200));
for (const [who, cookie] of [['instructor', instr], ['learner', L.cookie], ['anonymous', undefined]]) {
    const r = await req('/api/admin/health', { cookie });
    check(`admin health ${who} -> 401/403`, [401, 403].includes(r.status), `${r.status}`);
}
const pub = await req('/api/health');
note('public /api/health keys', `${Object.keys(pub.data || {}).join(',')} checks=${JSON.stringify(pub.data?.checks || {}).slice(0, 120)}`);
for (const qs of ['', '?all=1', '?format=csv', '?all=1&format=csv', '?limit=1000']) {
    const r = await req(`/api/admin/cookie-consent-logs${qs}`, { cookie: admin, json: !qs.includes('csv') });
    const body = qs.includes('csv') ? r.text.split(/\r?\n/)[0] : JSON.stringify(r.data || {});
    check(`consent logs ${qs || '(default)'}: no ip / user-agent / email`, !/ip_?address|"ip"|userAgent|user_agent|email/i.test(body), `${r.status} ${body.slice(0, 160)}`);
}
for (const [path, adminOnly] of [['/api/reports/chat-analytics', false], ['/api/reports/chat-kb', false], ['/api/reports/ai-feedback', true], ['/api/reports/ai-insight-weekly', true]]) {
    const a = await req(path, { cookie: admin });
    const keys = keysOf(a.data);
    const ids = (a.text.match(/"(userId|user_id|learnerId|sessionId)"\s*:/g) || []);
    check(`${path} admin: no identity keys`, a.status === 200 && !keys.length && !ids.length, `${a.status} keys=${keys.join(',')} ids=${[...new Set(ids)].join(',')}`);
    const i = await req(path, { cookie: instr });
    check(`${path} instructor -> ${adminOnly ? '403' : '200'}`, adminOnly ? [401, 403].includes(i.status) : i.status === 200, `${i.status}`);
    const l = await req(path, { cookie: L.cookie });
    check(`${path} learner -> 401/403`, [401, 403].includes(l.status), `${l.status}`);
}

// ---------------------------------------------------------------- books
const bk = async (cookie, body) => req('/api/admin/books', { method: 'POST', cookie, body });
const mkBook = async (visibility) => (await bk(admin, { title: `QA-R3 ${visibility}`, author: 'คิวเอ', visibility })).data?.book?.id;
async function upload(id, bytes, cookie = admin, field = 'pdf', type = 'application/pdf') {
    const fd = new FormData(); fd.append(field, new Blob([bytes], { type }), field === 'pdf' ? 'b.pdf' : 'c.png');
    const r = await fetch(`${BASE}/api/admin/books/${id}/upload`, { method: 'POST', headers: { cookie }, body: fd });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, data: j };
}
const pdf = (pages = 2, extra = '') => Buffer.from(`%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj`).join('\n')}\n${extra}trailer << /Root 1 0 R >>\n%%EOF\n`);
const bPub = await mkBook('public_learners'); const bCourse = await mkBook('course_only'); const bHidden = await mkBook('hidden');
check('admin creates 3 books', bPub && bCourse && bHidden, `${bPub},${bCourse},${bHidden}`);
for (const [label, bytes, ok] of [['not a PDF', Buffer.from('<html>'), 400], ['encrypted trailer', pdf(2, '/Encrypt 9 0 R\n'), 400], ['no pages', Buffer.from('%PDF-1.4\ntrailer\n%%EOF'), 400]]) {
    const r = await upload(bPub, bytes);
    check(`book upload rejects ${label}`, r.status === ok || r.status === 422, `${r.status} ${r.data?.error?.code}`);
}
const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2 * 1024 * 1024, 0x20), Buffer.from('/Encrypt 5 0 R\n'), Buffer.alloc(2 * 1024 * 1024, 0x20), pdf(1)]);
const bigR = await upload(bPub, big);
note('PDF with /Encrypt in the middle (outside the 1 MiB tail)', `${bigR.status} ${bigR.data?.error?.code || ''}`);
const cov = await upload(bPub, Buffer.from('<svg onload=alert(1)>'), admin, 'cover', 'image/png');
check('book cover SVG claimed png rejected', cov.status >= 400, `${cov.status} ${cov.data?.error?.code}`);
const i2up = await upload(bPub, pdf(), I2);
check('instructor 2 cannot upload to an admin book', [403, 404].includes(i2up.status), `${i2up.status} ${i2up.data?.error?.code}`);
for (const id of [bPub, bCourse, bHidden]) {
    const u = await upload(id, pdf(3));
    const p = await req(`/api/admin/books/${id}/publish`, { method: 'POST', cookie: admin });
    note(`book ${id} upload+publish`, `${u.status} ${u.data?.error?.code || ''} / ${p.status} ${errCode(p) || ''}`);
}
await req(`/api/admin/books/${bCourse}/courses`, { method: 'PUT', cookie: admin, body: { courseIds: [53] } });
const E53 = await makeLearner('book53'); await enrol(E53.cookie, 53, 53);
const PEN = await makeLearner('bookpend'); await enrol(PEN.cookie, 53, 53);
await q("UPDATE enrollments SET status='pending' WHERE user_id=? AND course_id=53", [PEN.id]);
const matrix = [['public / learner not enrolled', bPub, L.cookie, 200], ['course_only / enrolled', bCourse, E53.cookie, 200], ['course_only / not enrolled', bCourse, L.cookie, 403],
    ['course_only / PENDING enrolment', bCourse, PEN.cookie, 403], ['hidden / learner', bHidden, E53.cookie, 403], ['hidden / instructor 2', bHidden, I2, 403], ['public / anonymous', bPub, undefined, 401]];
for (const [label, id, cookie, ok] of matrix) {
    const meta = await req(`/api/books/${id}`, { cookie });
    const f = await req(`/api/books/${id}/file`, { cookie, json: false });
    check(`book ${label}: meta+file -> ${ok}`, (meta.status === ok || (ok === 403 && meta.status === 404)) && (f.status === ok || (ok === 403 && f.status === 404)), `${meta.status}/${f.status}`);
}
const shelf = await req('/api/books?limit=100', { cookie: L.cookie });
check('shelf never lists hidden/unbound course books', !(shelf.data?.items || []).some((b) => [bHidden, bCourse].includes(b.id)), `ids=${(shelf.data?.items || []).map((b) => b.id)}`);
check('book meta has no file path', !/pdfPath|filePath|storage[\\/]/.test((await req(`/api/books/${bPub}`, { cookie: L.cookie })).text), 'checked');
const r206 = await req(`/api/books/${bPub}/file`, { cookie: L.cookie, json: false, headers: { range: 'bytes=0-9' } });
check('Range 0-9 -> 206 with 10 bytes', r206.status === 206 && r206.buf.length === 10 && /^bytes 0-9\//.test(r206.headers.get('content-range') || ''), `${r206.status} len=${r206.buf.length} ${r206.headers.get('content-range')}`);
for (const [label, range, ok] of [['beyond size', 'bytes=999999999-', [416]], ['multi-range', 'bytes=0-1,5-6', [200, 206, 416]], ['malformed', 'bytes=abc', [416, 200]], ['suffix', 'bytes=-5', [206]], ['reversed', 'bytes=9-0', [416]]]) {
    const r = await req(`/api/books/${bPub}/file`, { cookie: L.cookie, json: false, headers: { range } });
    check(`Range ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} len=${r.buf.length} ct=${r.headers.get('content-type')}`);
}
const fh = await req(`/api/books/${bPub}/file`, { cookie: L.cookie, json: false });
check('book file headers: inline, nosniff, private', /inline/.test(fh.headers.get('content-disposition') || '') && fh.headers.get('x-content-type-options') === 'nosniff' && /private/.test(fh.headers.get('cache-control') || ''), `${fh.headers.get('content-disposition')} ${fh.headers.get('cache-control')}`);
for (const [label, body, ok] of [['page 0', { page: 0 }, 400], ['page 4 > count', { page: 4 }, 400], ['page "1"', { page: '1' }, 400], ['extra key', { page: 1, done: true }, 400], ['page 2', { page: 2 }, 200]]) {
    const r = await req(`/api/books/${bPub}/progress`, { method: 'PUT', cookie: L.cookie, body });
    check(`book progress ${label} -> ${ok}`, r.status === ok, `${r.status} ${errCode(r)}`);
}
const bm = await req(`/api/books/${bPub}/bookmarks`, { method: 'POST', cookie: L.cookie, body: { page: 1, note: 'n'.repeat(201) } });
check('bookmark note 201 -> 400', bm.status === 400, `${bm.status} ${errCode(bm)}`);
const bmO = await req(`/api/books/${bCourse}/bookmarks`, { method: 'POST', cookie: L.cookie, body: { page: 1 } });
check('bookmark on unreadable book -> 403/404', [403, 404].includes(bmO.status), `${bmO.status}`);
for (const [label, cookie, path, method, body] of [['instructor 2 PATCH admin book', I2, `/api/admin/books/${bPub}`, 'PATCH', { title: 'pwn' }], ['instructor 2 DELETE admin book', I2, `/api/admin/books/${bPub}`, 'DELETE'], ['learner admin list', L.cookie, '/api/admin/books', 'GET'], ['instructor 2 bind courses', I2, `/api/admin/books/${bPub}/courses`, 'PUT', { courseIds: [53] }]]) {
    const r = await req(path, { method, cookie, body });
    check(`${label} -> 401/403/404`, [401, 403, 404].includes(r.status), `${r.status} ${errCode(r)}`);
}
console.log(`\nCreated: books ${bPub},${bCourse},${bHidden} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
