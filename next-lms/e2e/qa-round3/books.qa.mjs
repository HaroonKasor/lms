/*
 * QA round 3: Phase 6 books (create/upload checks, Range, access by visibility x role, client pdfPath).
 * Run from next-lms/:  node e2e/qa-round3/books.qa.mjs
 * Creates qa-r2-* users (one promoted to INSTRUCTOR in the DB) and books "QA-R3 …".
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

// ---------------------------------------------------------------- books
const bk = async (cookie, body) => req('/api/admin/books', { method: 'POST', cookie, body });
const mkBook = async (visibility) => (await bk(admin, { title: `QA-R3 ${visibility}`, author: 'คิวเอ', visibility })).data?.book?.id; // round 4: pdfPath/pageCount are server-only (FIELD_SERVER_ONLY)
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
// Create trusts a client pdfPath/pageCount: instructor 2 points a PUBLIC book at the seeded course_only PDF.
const steal = await bk(I2, { title: 'QA-R3 borrowed', author: 'x', visibility: 'public_learners', pdfPath: 'phase6-book-demo.pdf', pageCount: 1 });
const stealId = steal.data?.book?.id;
const stealPub = stealId ? await req(`/api/admin/books/${stealId}/publish`, { method: 'POST', cookie: I2 }) : null;
const stolen = stealId ? await req(`/api/books/${stealId}/file`, { cookie: L.cookie, json: false }) : null;
check("book create refuses a client pdfPath (no reuse of another owner course_only PDF)", steal.status === 400 && (!stolen || stolen.status !== 200), `create=${steal.status} ${errCode(steal) || ''} publish=${stealPub?.status} learnerFile=${stolen?.status} bytes=${stolen?.buf?.length}`);
for (const p of ['../../.env.local', '..\..\package.json', '/etc/passwd']) {
    const r = await bk(I2, { title: 'QA-R3 trav', author: 'x', visibility: 'public_learners', pdfPath: p, pageCount: 1 });
    const id = r.data?.book?.id; const f = id ? await req(`/api/books/${id}/file`, { cookie: I2, json: false }) : null;
    check(`book pdfPath ${p} never serves a file outside storage`, !f || f.status !== 200, `create=${r.status} file=${f?.status}`);
}
const pc = await bk(I2, { title: 'QA-R3 pages', author: 'x', visibility: 'hidden', pdfPath: 'phase6-book-demo.pdf', pageCount: 99999 });
note('book create pageCount 99999 (not checked against the file)', `${pc.status} ${errCode(pc) || ''}`);
console.log(`
Created: books ${bPub},${bCourse},${bHidden},${stealId} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
