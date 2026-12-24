#!/usr/bin/env node
/*
 * QA round 7, pass 3 (Codex O, P, Q + live K/L). Dev server QA_BASE (:3005) only.
 * XFF range 172.31.x.x (not used before). qa-r7-* fixtures, purged at the end.
 * Needs DEMO_PASSWORD and QA_PASSWORD in the environment. Never prints secrets.
 * Run from next-lms/:  node e2e/qa-round7/r3.qa.mjs [--only=P1,P2,Q,O,K,MP]
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { envValue } from '../phase7/lib/core.mjs';
import {
    req, errCode, one, sql, rec, saveResults, in_, admin, mkUser, mkCourse, mkRound, mkSection, enrol, mkPackage, mkBook, cleanup, onLate, TAG7, RUN7, QA_PW, BASE,
} from './lib.mjs';

const ONLY = (process.argv.find((x) => x.startsWith('--only=')) || '').slice(7);
const on = (k) => !ONLY || ONLY.split(',').includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const G = (g) => (id, what, r, pass, note = '') => rec(g, id, what, r, pass, note);
const ip = () => `172.31.${crypto.randomInt(1, 255)}.${crypto.randomInt(1, 255)}`;
const ORIGIN = { origin: BASE, 'sec-fetch-site': 'same-origin' };
const put = (cookie, body) => req('/api/courses/sections', { method: 'PUT', cookie, body });
const beacon = (cookie, sectionId) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body: { watchedDelta: 0 } });
const ans = (cookie, p) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie, body: { pageId: p.quizPageId, answer: ['ข'] } });
const prog = (cookie, p) => req(`/api/lesson-packages/${p.id}/progress`, { method: 'PUT', cookie, body: { currentPage: 1 } });
const enrRow = (userId, courseId) => one('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1', [userId, courseId]);
const qaUserIds = [];
const track = (u) => { qaUserIds.push(Number(u.id)); return u; };
const user = async (role, prefix) => track(await mkUser(role, prefix));
const notes = (enrollmentId) => sql("SELECT type, COUNT(*) n FROM notifications WHERE CAST(JSON_EXTRACT(payload_json,'$.enrollmentId') AS UNSIGNED)=? GROUP BY type", [Number(enrollmentId)]);

/** One section bound to a package that the learner completed while the section was inactive; backfill skipped by cursor. */
async function staged(a, cert) {
    const extra = cert ? { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } : {};
    const c = await mkCourse({ extra });
    const r = await mkRound(c.id, { extra });
    const s = await mkSection(c.id);
    const p = await mkPackage(c.id);
    await put(a, { id: s.id, name: 'race', lessonPackageId: p.id });
    await put(a, { id: s.id, name: 'race', status: 'inactive' });
    const L = await user('LEARNER', 'r3race');
    await enrol(L.cookie, c.id, r.id);
    await ans(L.cookie, p);
    const e = await enrRow(L.id, c.id);
    await put(a, { id: s.id, name: 'race', status: 'active', lessonPackageId: p.id, packageCompletionBackfillAfter: Number(e.id) });
    return { c, s, p, L, e };
}

async function main() {
    const a = await admin();

    /* ======================================================= P1: N1 bind with many completed learners */
    if (on('P1')) {
        const t = G('P1');
        const c = await mkCourse();
        const r = await mkRound(c.id);
        const s = await mkSection(c.id);
        const p = await mkPackage(c.id);
        const N = 30;
        const L = [];
        while (L.length < N) {
            const batch = await Promise.all(Array.from({ length: Math.min(3, N - L.length) }, () => user('LEARNER', 'r3n1')));
            for (const u of batch) { await enrol(u.cookie, c.id, r.id); const x = await ans(u.cookie, p); if (!x.data?.completed) throw new Error(`answer ${x.status}`); }
            L.push(...batch);
        }
        let tb = Date.now();
        let x = await put(a, { id: s.id, name: 'bind', lessonPackageId: p.id });
        const ms = Date.now() - tb;
        let rows = Number((await one("SELECT COUNT(*) n FROM learning_progress WHERE section_id=? AND status='completed'", [s.id])).n);
        t('bind-time', `bind with ${N} learners who completed the package`, x, x.status === 200 && ms < 10000, `${ms} ms, backfill=${JSON.stringify(x.data?.packageCompletionBackfill)}, completed rows now ${rows}/${N}`);
        tb = Date.now();
        x = await put(a, { id: s.id, name: 'bind', lessonPackageId: p.id, packageCompletionBackfillAfter: x.data?.packageCompletionBackfill?.nextAfterId });
        rows = Number((await one("SELECT COUNT(*) n FROM learning_progress WHERE section_id=? AND status='completed'", [s.id])).n);
        t('continuation', 'one continuation PUT', x, x.status === 200, `${Date.now() - tb} ms, backfill=${JSON.stringify(x.data?.packageCompletionBackfill)}, rows ${rows}/${N}`);
        // self-heal for the rest: beacons from 5 learners not yet projected
        const pending = [];
        for (const u of L) { const e = await enrRow(u.id, c.id); const row = await one('SELECT status FROM learning_progress WHERE enrollment_id=? AND section_id=?', [e.id, s.id]); if (row?.status !== 'completed') pending.push(u); }
        const heal = [];
        for (const u of pending.slice(0, 5)) { const b = await beacon(u.cookie, s.id); heal.push(`${b.status}/${b.ms}ms`); }
        rows = Number((await one("SELECT COUNT(*) n FROM learning_progress WHERE section_id=? AND status='completed'", [s.id])).n);
        t('self-heal-rest', `${Math.min(5, pending.length)} not-yet-projected learners open the section (beacon)`, { status: heal.join(',') }, heal.every((h) => h.startsWith('200')), `rows now ${rows}/${N}; still unprojected until they visit: ${N - rows} (info)`);
        // learner who joins after the bind
        const late = await user('LEARNER', 'r3late');
        await enrol(late.cookie, c.id, r.id);
        const b0 = await beacon(late.cookie, s.id);
        const ax = await ans(late.cookie, p);
        const e = await enrRow(late.id, c.id);
        const row = await one('SELECT status FROM learning_progress WHERE enrollment_id=? AND section_id=?', [e.id, s.id]);
        t('join-after-bind', 'learner enrols after the bind: beacon before the package, then answers', ax, b0.status === 409 && ax.status === 200 && row?.status === 'completed' && e.status === 'completed', `beacon-before ${b0.status} ${errCode(b0)}; answer ${ax.status}; section ${row?.status}; enrolment ${e.status}`);
    }

    /* ======================================================= P2: N2 concurrency, certificates, notifications */
    if (on('P2')) {
        const t = G('P2');
        for (const [cert, nb, na, np] of [[true, 8, 4, 3], [true, 12, 5, 3], [false, 10, 5, 5]]) {
            const { s, p, L, e, c } = await staged(a, cert);
            const calls = [
                ...Array.from({ length: nb }, () => ['beacon', () => beacon(L.cookie, s.id)]),
                ...Array.from({ length: na }, () => ['answer', () => ans(L.cookie, p)]),
                ...Array.from({ length: np }, () => ['progress', () => prog(L.cookie, p)]),
            ];
            const t0 = Date.now();
            let done = false; const by = [];
            const probe = (async () => { while (!done) { const h = await req('/api/health', { ip: ip() }); by.push(h.ms); await sleep(250); } })();
            const rs = await Promise.all(calls.map(([, f]) => f()));
            const wall = Date.now() - t0; done = true; await probe;
            const busy = rs.map((x, i) => [calls[i][0], x]).filter(([, x]) => x.status === 409);
            const bodiesOk = busy.every(([, x]) => x.data?.error?.code && typeof x.data.error.message === 'string');
            const retries = [];
            for (const [kind] of busy) { const f = calls.find(([k]) => k === kind)[1]; const y = await f(); retries.push(`${kind}:${y.status}`); }
            const certs = Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [e.id])).n);
            const lp = Number((await one('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=? AND section_id=?', [e.id, s.id])).n);
            const st = (await enrRow(L.id, c.id)).status;
            const nt = Object.fromEntries((await notes(e.id)).map((x) => [x.type, Number(x.n)]));
            const n500 = rs.filter((x) => x.status >= 500).length;
            const label = `${nb + na + np}-${cert ? 'cert' : 'nocert'}`;
            t(`parallel-${label}`, `${nb} beacons + ${na} answers + ${np} progress in parallel, certificate ${cert ? 'on' : 'off'}`,
                { status: rs.map((x) => x.status).join(',') },
                n500 === 0 && bodiesOk && retries.every((x) => /:200$/.test(x)) && lp === 1 && st === 'completed' && certs === (cert ? 1 : 0)
                    && (nt.COURSE_COMPLETED || 0) === 1 && (nt.CERTIFICATE_ISSUED || 0) === (cert ? 1 : 0),
                `certificates=${certs} rows=${lp} enrolment=${st} notifications=${JSON.stringify(nt)} | 500s=${n500} | bystander /api/health max ${Math.max(0, ...by)} ms (n=${by.length}) | wall ${wall} ms | codes ${rs.map((x, i) => `${calls[i][0][0]}${x.status}${x.status !== 200 ? `:${errCode(x)}` : ''}`).join(',')} | 409 bodies ${busy.map(([, x]) => JSON.stringify(x.data)).slice(0, 1).join('') || 'none'} | retries ${retries.join(',') || 'none'} | max ${Math.max(...rs.map((x) => x.ms))} ms`);
        }
    }

    /* ======================================================= Q: 429 copy per route, back-off live */
    if (on('Q')) {
        const t = G('Q');
        const burst = async (pathName, body) => { const x = ip(); let last; for (let i = 0; i < 31; i += 1) last = await req(pathName, { method: 'POST', ip: x, body: body(i) }); return last; };
        const msgs = {};
        for (const [name, p, body] of [
            ['login', '/api/auth/login', (i) => ({ username: `qa-r7-${RUN7}-r3spray${i}`, password: 'x' })],
            ['forgot', '/api/auth/forgot-password', () => ({ email: `qa-r7-${RUN7}-nobody@example.test` })],
            ['register', '/api/auth/register', () => ({})],
            ['reset', '/api/auth/reset-password', () => ({ token: 'x', password: 'y' })],
        ]) {
            const last = await burst(p, body);
            msgs[name] = last.data?.error?.message;
            t(`proxy-429-${name}`, `31st ${p} from one IP`, last, last.status === 429 && errCode(last) === 'RATE_LIMITED' && !!last.headers.get('retry-after'), `message "${last.data?.error?.message}" retry-after ${last.headers.get('retry-after')}`);
        }
        t('copy-differs', 'login copy mentions failed sign-ins; the other routes do not', { status: 'see note' }, /เข้าสู่ระบบ/.test(msgs.login || '') && !/เข้าสู่ระบบผิด/.test(`${msgs.forgot}${msgs.register}${msgs.reset}`), JSON.stringify(msgs));
        // a real account stays usable after many unknown-name failures (live, small scale)
        const v = await user('LEARNER', 'r3q');
        for (let i = 0; i < 40; i += 1) await req('/api/auth/login', { method: 'POST', ip: ip(), body: { username: `qa-r7-${RUN7}-ghost${i}`, password: 'x' } });
        const ok = await req('/api/auth/login', { method: 'POST', ip: ip(), body: { username: v.username, password: QA_PW } });
        t('real-account-after-spray', 'real account signs in after 40 unknown-name failures', ok, ok.status === 200);
    }

    /* ======================================================= O: public course reviews */
    if (on('O')) {
        const t = G('O');
        const P = '/api/course-reviews/public';
        let r = await req(P, { ip: ip() });
        const keys = JSON.stringify(r.data?.items?.[0] || {});
        t('anon-get', `anonymous GET ${P}`, r, r.status === 200 && Array.isArray(r.data?.items) && r.headers.get('cache-control')?.includes('no-store'), `total ${r.data?.total} keys ${Object.keys(r.data || {}).join(',')} item ${keys.slice(0, 220)}`);
        t('no-pii-fields', 'items carry no username, e-mail, user id or stored avatar URL', r, !/username|email|userId|user_id|"avatarUrl":"\/api|phone/.test(r.text), `avatar values ${[...new Set((r.data?.items || []).map((x) => x.reviewer?.avatarUrl))].join(',')}`);
        r = await req(P, { method: 'HEAD', ip: ip() });
        t('anon-head', 'anonymous HEAD', r, r.status === 200);
        for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            r = await req(P, { method: m, ip: ip(), body: {} });
            t(`anon-${m}`, `anonymous ${m}`, r, in_(r.status, [401, 403, 405]), `status ${r.status} ${errCode(r) || ''}`);
        }
        r = await req(P, { method: 'POST', ip: ip(), headers: { 'x-http-method-override': 'GET', 'x-method-override': 'GET' }, body: {} });
        t('override', 'POST + X-HTTP-Method-Override: GET', r, in_(r.status, [401, 403, 405]), `status ${r.status}`);
        for (const p of [`${P}/`, `${P}X`, `${P}x/1`, '/api/course-reviews/PUBLIC', `${P}%2F..%2F`, `${P};x`, `${P}/..%2Fx`, '/api/course-reviews', '/api/course-reviews/1', `${P}/../1`]) {
            r = await req(p, { ip: ip() });
            t(`lookalike-${p.replace(/\W+/g, '_')}`, `anonymous GET ${p}`, r, r.status !== 200 || p === `${P}/`, `status ${r.status} ${errCode(r) || ''} loc=${r.headers.get('location') || '-'}`);
        }
        // raw path (no client normalisation)
        const raw = (p) => new Promise((resolve) => { const u = new URL(BASE); const q = http.request({ host: u.hostname, port: u.port, path: p, method: 'GET', headers: { 'x-forwarded-for': ip() } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); q.on('error', () => resolve('ERR')); q.end(); });
        for (const p of ['/api/course-reviews/public/../', '/api/course-reviews/public/../1', '/api/course-reviews/public/..%2f1', '//api/course-reviews/public', '/api/course-reviews/./public']) {
            const st = await raw(p);
            t(`raw-${p.replace(/\W+/g, '_')}`, `raw path ${p}`, { status: st }, st !== 200 || p.endsWith('/./public') || p.startsWith('//'), '(200 allowed only when it resolves to the public route itself)');
        }
        const bad = ['pageSize=51', 'pageSize=0', 'pageSize=-1', 'pageSize=1e3', 'pageSize=abc', 'pageSize=10&pageSize=20', 'page=0', 'page=99999999999999999999', 'page=', 'rating=6', 'rating=0', 'courseId=abc', 'courseId=-1', 'sort=bogus', 'sort=', 'pageSize=50.5', 'pageSize= 5'];
        const res = [];
        for (const q of bad) { r = await req(`${P}?${q}`, { ip: ip() }); res.push(`${q}->${r.status}`); }
        t('query-validation', 'bad query parameters', { status: 'see note' }, res.every((x) => x.endsWith('->400')), res.join(' | '));
        r = await req(`${P}?page=1000000`, { ip: ip() });
        t('page-huge', 'page=1000000', r, r.status === 200 && r.data?.items?.length === 0);
        r = await req(`${P}?pageSize=50`, { ip: ip() });
        t('pagesize-max', 'pageSize=50', r, r.status === 200 && (r.data?.items?.length || 0) <= 50, `${r.ms} ms`);
        // leak fixtures: a visible course with reviews by an active, a suspended user, and a hidden review; a draft course
        const cV = await mkCourse(); const rV = await mkRound(cV.id);
        const cD = await mkCourse({ extra: { visibility: 'hidden' } }); const rD = await mkRound(cD.id);
        const ua = await user('LEARNER', 'r3rv'); const us = await user('LEARNER', 'r3rs'); const uh = await user('LEARNER', 'r3rh'); const ud = await user('LEARNER', 'r3rd');
        const reviewIds = [];
        onLate(async () => { if (reviewIds.length) await sql(`DELETE FROM course_reviews WHERE id IN (${reviewIds.map(() => '?').join(',')})`, reviewIds); });
        const mkReview = async (u, course, round, text, isPublic = 1) => {
            await enrol(u.cookie, course.id, round.id);
            const e = await enrRow(u.id, course.id);
            await sql("UPDATE enrollments SET status='completed', completed_at=NOW(), progress_percent=100 WHERE id=?", [e.id]);
            const ins = await sql('INSERT INTO course_reviews (course_id, user_id, enrollment_id, rating, review_text, is_public, created_at, updated_at) VALUES (?,?,?,?,?,?,NOW(),NOW())', [course.id, u.id, e.id, 5, text, isPublic]);
            reviewIds.push(Number(ins.insertId));
        };
        await mkReview(ua, cV, rV, `${TAG7} visible`);
        await mkReview(us, cV, rV, `${TAG7} by-suspended`);
        await mkReview(uh, cV, rV, `${TAG7} hidden`, 0);
        await mkReview(ud, cD, rD, `${TAG7} private-course`);
        await req(`/api/users?id=${us.id}`, { method: 'PUT', cookie: a, body: { status: 'suspended' } });
        const pub = await one('SELECT publish_status ps, visibility v, authoring_status s, authoring_visibility av FROM courses WHERE id=?', [cV.id]).catch(() => null);
        r = await req(`${P}?courseId=${cV.id}`, { ip: ip() });
        const texts = (r.data?.items || []).map((x) => x.comment);
        r2: {
            const rd = await req(`${P}?courseId=${cD.id}`, { ip: ip() });
            const all = await req(`${P}?pageSize=50&sort=newest`, { ip: ip() });
            const allTexts = (all.data?.items || []).map((x) => x.comment).filter((x) => x.includes(TAG7));
            t('leak', 'only the public review of an active user on a public course is listed', r,
                !texts.some((x) => /by-suspended|hidden/.test(x)) && !(rd.data?.items || []).length && !allTexts.some((x) => /by-suspended|hidden|private-course/.test(x)),
                `course list ${JSON.stringify(texts)} (course row ${JSON.stringify(pub)}); private course ${rd.status} items ${(rd.data?.items || []).length}; site-wide QA items ${JSON.stringify(allTexts)}; reviewer name shown: "${r.data?.items?.[0]?.reviewer?.name || '-'}"`);
            break r2;
        }
        // rate limit 120 / IP / 10 min
        const x = ip();
        let n = 0; let last;
        for (let i = 0; i < 125; i += 1) { last = await req(`${P}?pageSize=1`, { ip: x }); if (last.status === 429) { n = i + 1; break; } }
        t('rate-limit', '125 requests from one IP', last, last.status === 429 && n === 121 && errCode(last) === 'RATE_LIMITED', `first 429 at #${n} retry-after ${last.headers.get('retry-after')} message "${last.data?.error?.message}"`);
        const other = await req(`${P}?pageSize=1`, { ip: ip() });
        t('rate-limit-xff', 'next request with a different X-Forwarded-For (dev trusts 1 hop; info)', other, true, `status ${other.status}`);
    }

    /* ======================================================= K/L: health, invite origin */
    if (on('K')) {
        const t = G('K');
        let r = await req('/api/health', { ip: ip() });
        t('health-anon', 'anonymous GET /api/health', r, r.status === 200 && !/mail|appUrl|version|env/i.test(r.text), r.text.slice(0, 200));
        r = await req('/api/health?details=1', { ip: ip() });
        t('health-details-anon', 'anonymous ?details=1', r, r.status === 401, `${r.status} ${errCode(r)}`);
        const L = await user('LEARNER', 'r3h');
        r = await req('/api/health?details=1', { cookie: L.cookie, ip: ip() });
        t('health-details-learner', 'learner ?details=1', r, r.status === 403 && !/mail/.test(r.text), `${r.status} ${errCode(r)}`);
        r = await req('/api/health?details=1', { cookie: a, ip: ip() });
        t('health-details-admin', 'admin ?details=1', r, r.status === 200 && /mail/.test(r.text), r.text.slice(0, 260));
        r = await req('/api/health?details=1&details=0', { cookie: L.cookie, ip: ip() });
        t('health-details-dup', 'learner ?details=1&details=0', r, r.status === 403 || !/mail/.test(r.text), `${r.status}`);
        r = await req('/api/health?DETAILS=1', { cookie: L.cookie, ip: ip() });
        t('health-details-case', 'learner ?DETAILS=1', r, !/mail/.test(r.text), `${r.status}`);
        // invite with spoofed host headers
        const uname = `qa-r7-${RUN7}-r3inv`;
        r = await req('/api/users', { method: 'POST', cookie: a, ip: ip(), headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' }, body: { username: uname, email: `${uname}@example.test`, fullName: 'คิวเอ เชิญ', role: 'LEARNER', invite: true } });
        if (r.data?.user?.id) qaUserIds.push(Number(r.data.user.id));
        const created = await one('SELECT id, email FROM users WHERE username=?', [uname]);
        if (created && !qaUserIds.includes(Number(created.id))) qaUserIds.push(Number(created.id));
        t('invite-spoofed-host', 'admin invites a user with Host / X-Forwarded-Host = evil.example', r, in_(r.status, [200, 201]) && !/evil\.example/.test(r.text), `status ${r.status} ${errCode(r) || ''}; body mentions evil: ${/evil/.test(r.text)}; link is e-mailed only (mail sink not running), origin comes from APP_URL in code`);
    }

    /* ======================================================= MP: multipart temp files after rejected / aborted uploads */
    if (on('MP')) {
        const t = G('MP');
        const store = path.resolve(envValue('BOOK_STORAGE_DIR') || envValue('MEDIA_STORAGE_DIR') || 'storage/books');
        const temps = () => fs.readdirSync(store).filter((f) => f.startsWith('.upload-')).length;
        const before = temps();
        const book = await mkBook({ cookie: a, publish: false });
        // oversize cover (> 5 MB)
        const fd = new FormData(); fd.append('cover', new Blob([Buffer.alloc(6 * 1024 * 1024, 1)], { type: 'image/png' }), 'c.png');
        let r = await req(`/api/admin/books/${book.id}/upload`, { method: 'POST', cookie: a, form: fd });
        const fd2 = new FormData(); fd2.append('pdf', new Blob([Buffer.from('not a pdf at all')], { type: 'application/pdf' }), 'b.pdf');
        const r2 = await req(`/api/admin/books/${book.id}/upload`, { method: 'POST', cookie: a, form: fd2 });
        // aborted mid-stream
        const aborted = await new Promise((resolve) => {
            const u = new URL(BASE); const boundary = '----qa' + crypto.randomBytes(6).toString('hex');
            const q = http.request({ host: u.hostname, port: u.port, path: `/api/admin/books/${book.id}/upload`, method: 'POST', headers: { cookie: a, 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': 3 * 1024 * 1024, 'x-forwarded-for': ip() } });
            q.on('error', () => resolve('aborted'));
            q.write(`--${boundary}\r\nContent-Disposition: form-data; name="pdf"; filename="b.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n`);
            q.write(Buffer.alloc(512 * 1024, 32));
            setTimeout(() => { q.destroy(); resolve('destroyed'); }, 1500);
        });
        await sleep(3000);
        const after = temps();
        t('temps', 'temp upload dirs after an oversize cover, a fake PDF and an aborted stream', { status: `${before}->${after}` }, after <= before, `oversize ${r.status} ${errCode(r)}; fake pdf ${r2.status} ${errCode(r2)}; aborted ${aborted}; store ${path.basename(store)}`);
    }
}

let failed = false;
try { await main(); } catch (e) { failed = true; console.log(`ERROR ${e.stack || e.message}`); }
// notifications created for this run's learners (course completed / certificate issued)
if (qaUserIds.length) {
    const ph = qaUserIds.map(() => '?').join(',');
    await sql(`DELETE nr FROM notification_recipients nr JOIN notifications n ON n.id=nr.notification_id WHERE n.created_by IN (${ph})`, qaUserIds).catch((e) => console.log(`notif cleanup ${e.message}`));
    await sql(`DELETE FROM notifications WHERE created_by IN (${ph})`, qaUserIds).catch((e) => console.log(`notif cleanup ${e.message}`));
}
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
fs.writeFileSync(path.join('C:/Users/Haroon/AppData/Local/Temp/claude/s/324780344305/scratchpad/qa-r7', `r3-users-${RUN7}.json`), JSON.stringify(qaUserIds));
saveResults('r3');
if (failed) process.exitCode = 1;
