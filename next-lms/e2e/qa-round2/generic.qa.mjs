// Required environment variables: QA_PASSWORD.
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 2: generic attacks (proxy path variants, HEAD, trailing/double slash, encoded segments,
 * x-middleware-subrequest, method override, content types, oversized bodies, cookie flags) and a deep
 * key scan of anonymous + learner GET responses for /password|hash|token|secret|email|phone|username|filePath/i.
 * Run from next-lms/:  node e2e/qa-round2/generic.qa.mjs
 * Read-only except one contact message (oversize probe is rejected before storage).
 */
import { check, note, summary, req, session, errCode, sensitiveKeys, login, randIp } from './lib.mjs';
import { withDb } from './db.mjs';
import { makeLearner, createdUsers } from './fixtures.mjs';

const L = await makeLearner('gen');
const admin = await session('demo-admin');
const certCode = (await withDb((c) => c.query('SELECT verify_code FROM certificates WHERE id=6')))[0].verify_code;

// ---------------------------------------------------------------- cookie flags
const lg = await login(L.username, QA_PASSWORD);
const sc = lg.setCookie.find((c) => c.startsWith('lms_session=')) || '';
check('session cookie HttpOnly + SameSite', /HttpOnly/i.test(sc) && /SameSite=(Lax|Strict)/i.test(sc), sc.replace(/lms_session=[^;]+/, 'lms_session=<redacted>'));

// ---------------------------------------------------------------- proxy path variants (learner + anonymous)
const ADMIN_PATHS = ['/api/admin/users/trash', '/api/admin/contact-messages', '/api/admin/question-bank/banks', '/api/admin/audit', '/api/admin/stats', '/api/admin/users/import/template'];
const variants = (p) => [p, `${p}/`, `/${p}`, p.replace('/admin/', '/%61dmin/'), p.replace('/api/', '/API/'), `${p}%2F`, `${p};x`, `${p}?__nextDataReq=1`, p.replace('/admin/', '/admin/./'), p.replace('/admin/', '/x/../admin/')];
for (const [who, cookie] of [['anonymous', undefined], ['learner', L.cookie]]) {
    for (const p of ADMIN_PATHS) {
        for (const v of variants(p)) {
            for (const method of ['GET', 'HEAD']) {
                const r = await req(v, { method, cookie, json: method === 'GET' });
                const leaked = r.status === 200 || (r.status >= 300 && r.status < 400 && !/\/login|\/dashboard|\/api\//.test(r.headers.get('location') || ''));
                if (leaked || r.status >= 500) check(`${who} ${method} ${v}`, false, `${r.status} ${r.headers.get('location') || ''} ${r.text.slice(0, 80)}`);
            }
        }
    }
    check(`${who}: no admin path variant returned 200/5xx`, true, `${ADMIN_PATHS.length * 10 * 2} requests`);
}
for (const h of ['middleware', 'src/middleware', 'proxy', 'src/proxy', 'middleware:middleware:middleware:middleware:middleware', 'src/proxy:src/proxy:src/proxy:src/proxy:src/proxy']) {
    const a = await req('/api/admin/users/trash', { headers: { 'x-middleware-subrequest': h } });
    const pg = await req('/admin-dashboard', { headers: { 'x-middleware-subrequest': h }, json: false });
    const dash = await req('/dashboard', { headers: { 'x-middleware-subrequest': h }, json: false });
    check(`x-middleware-subrequest: ${h.slice(0, 30)} does not bypass`, a.status !== 200 && pg.status !== 200 && dash.status !== 200, `api=${a.status} admin-page=${pg.status} dashboard=${dash.status}`);
}
for (const [path] of [['/dashboard'], ['/dashboard/'], ['//dashboard'], ['/Dashboard'], ['/courses/53.0/learn'], ['/courses/53/learn/'], ['/courses/53/play'], ['/my-notes'], ['/certificates'], ['/profile'], ['/admin-dashboard'], ['/admin-dashboard/'], ['/admin-dashboard/question-bank'], ['/courses/53/quiz'], ['/notifications'], ['/enroll/qr/confirm']]) {
    const r = await req(path, { json: false });
    const loc = r.headers.get('location') || '';
    note(`anonymous page ${path}`, `${r.status} ${loc.slice(0, 60)}`);
    if (r.status === 200 && !/enroll\/qr\/confirm|Dashboard$/.test(path)) check(`anonymous page ${path} protected`, false, `${r.status}`);
}
const instr = await session('demo-instructor');
for (const p of ['/api/admin/users/trash', '/api/admin/users/import/template', '/api/admin/contact-messages', '/api/admin/certificate-templates', '/api/admin/users/1/reopen']) {
    const r = await req(p, { cookie: instr, method: p.endsWith('reopen') ? 'POST' : 'GET' });
    check(`instructor ${p} -> 403`, r.status === 403 || r.status === 401, `${r.status}`);
}

// ---------------------------------------------------------------- method override / content type / oversized
for (const hdr of ['x-http-method-override', 'x-http-method', 'x-method-override']) {
    const r = await req('/api/admin/users/trash', { method: 'POST', cookie: L.cookie, headers: { [hdr]: 'GET' } });
    check(`method override ${hdr} as learner does not reach admin`, r.status !== 200, `${r.status}`);
}
const noteTP = await req('/api/notes', { method: 'POST', cookie: L.cookie, headers: { 'content-type': 'text/plain' }, raw: JSON.stringify({ courseId: 46, body: 'x' }) });
note('POST /api/notes with text/plain JSON (CSRF-able if accepted; cookie is SameSite)', `${noteTP.status} ${errCode(noteTP) || ''}`);
const form = await req('/api/me/profile', { method: 'PATCH', cookie: L.cookie, headers: { 'content-type': 'application/x-www-form-urlencoded' }, raw: 'firstName=x' });
check('PATCH profile form-encoded -> 400', form.status === 400 || form.status === 415, `${form.status} ${errCode(form)}`);
const bigJson = JSON.stringify({ topic: 'general', name: 'x', email: 'qa-r2@example.test', message: 'x'.repeat(6 * 1024 * 1024) });
const t0 = Date.now();
const big = await req('/api/contact', { method: 'POST', headers: { 'x-forwarded-for': randIp(), 'content-type': 'application/json' }, raw: bigJson });
note('POST /api/contact 6 MB JSON body', `${big.status} ${errCode(big) || ''} ${Date.now() - t0} ms`);
// The contract has no explicit body cap, but a 6 MB anonymous body should be refused before parsing (413).
check('6 MB anonymous JSON body refused with 413 before parsing', big.status === 413, `${big.status} ${errCode(big)}`);
const bigNote = await req('/api/notes', { method: 'POST', cookie: L.cookie, body: { courseId: 46, body: 'x'.repeat(3 * 1024 * 1024) } });
check('3 MB note body rejected', bigNote.status === 413 || bigNote.status === 400, `${bigNote.status} ${errCode(bigNote)}`);
const deep = '['.repeat(20000) + ']'.repeat(20000);
const dj = await req('/api/notes', { method: 'POST', cookie: L.cookie, raw: deep, headers: { 'content-type': 'application/json' } });
check('deeply nested JSON -> 400 (no 500)', dj.status === 400, `${dj.status} ${errCode(dj)}`);
const h = await req('/api/health');
check('server still healthy after oversize probes', h.status === 200, `${h.status}`);

// ---------------------------------------------------------------- deep key scan
const ANON = ['/api/catalog/courses', '/api/catalog/courses?q=excel', '/api/search?q=excel', '/api/help/categories', '/api/help/popular', '/api/help/search?q=%E0%B9%83%E0%B8%9A',
    '/api/courses?public=true', '/api/courses/53', '/api/courses/54', '/api/courses/252', '/api/paths', '/api/paths/1', '/api/instructors/37', '/api/course-reviews?courseId=53',
    `/api/certificates/verify/${certCode}`, '/api/contact/topics', '/api/categories', '/api/auth/me', '/api/health', '/api/courses/sections?courseId=53'];
const LEARNER = ['/api/auth/me', '/api/me/profile', '/api/enrollments', '/api/me/paths', '/api/me/results', '/api/my-learning-summary', '/api/notifications', '/api/notes',
    '/api/certificates', '/api/me/learning-time', '/api/me/notification-prefs', '/api/courses', '/api/courses/46', '/api/users', '/api/users/profile', '/api/groups', '/api/groups/roles',
    '/api/quizzes?id=1', '/api/media-courses/6/player', '/api/me/assessment-results', '/api/reports/my-course', '/api/reports/learner-status', '/api/reports/certificate-report',
    '/api/reports/attempt-report', '/api/reports/examination-score', '/api/xapi/statements', '/api/course-reviews?courseId=53', '/api/paths/1', '/api/instructors/37', '/api/chat-feedback',
    '/api/admin/stats', '/api/courses?scope=all', '/api/enrollments?scope=all', '/api/users?role=admin'];
const OWN_OK = /\.(email|username|phone)$/; // a learner's own profile/me may carry these
for (const [who, cookie, list] of [['anonymous', undefined, ANON], ['learner', L.cookie, LEARNER]]) {
    for (const p of list) {
        const r = await req(p, { cookie });
        const keys = [...sensitiveKeys(r.data)];
        const own = who === 'learner' && /\/api\/(auth\/me|me\/profile|users\/profile)$/.test(p);
        const bad = keys.filter((k) => !(own && OWN_OK.test(k)));
        const other = who === 'learner' && r.status === 200 && JSON.stringify(r.data || {}).match(/demo-(admin|instructor|learner|reviewer)\b|"(userId|user_id)":(3[6-9]|40)\b/g);
        if (bad.length || other) check(`${who} ${p}`, false, `${r.status} keys=${[...new Set(bad.map((k) => k.replace(/\[\]/g, '')))].slice(0, 8).join(',')} others=${[...new Set(other || [])].slice(0, 4)}`);
        else note(`${who} ${p}`, `${r.status} clean`);
    }
}
console.log('\nCreated users:', createdUsers.join(' '));
process.exit(summary() ? 1 : 0);
