/*
 * QA round 11 / L: 30 different learners POST /api/quizzes (legacy) at once with a bystander;
 * quick regression: inactive enrolment 403s, login 401 contract, health.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, TAG, pct, ex, login, RUN } from './lib.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = await mkUserLoggedIn('ladm', { roles: ['ADMIN'] });
const bystander = await mkUserLoggedIn('lby');
const courseId = await mkCourse({ extra: { has_certificate: 1, certificate_mode: 'auto' } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r11 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);
const qr = await req('/api/quizzes', { method: 'POST', cookie: admin.cookie, body: { courseId, sectionId, title: `${TAG} legacy`, passingScore: 60, maxAttempts: 1, timeLimit: 0, questions: Array.from({ length: 3 }, (_, i) => ({ question: `ข้อ ${i + 1}`, options: ['ก', 'ข', 'ค'], correctAnswer: 1 })) } });
const quizId = Number(qr.data?.quiz?.id);
async function withBystander(burst) {
    let stop = false; const lat = [];
    const loop = (async () => { await sleep(50); while (!stop) { for (const p of ['/api/auth/me', '/api/catalog/courses', '/api/users/profile']) { const r = await req(p, { cookie: bystander.cookie, xff: '10.111.250.9' }); lat.push({ p, ms: r.ms, s: r.status }); if (stop) break; } } })();
    const t0 = performance.now(); const out = await burst(); const wall = performance.now() - t0; stop = true; await loop;
    const ms = lat.map((x) => x.ms);
    return { out, wall, by: `n=${lat.length} p50=${Math.round(pct(ms, 0.5) || 0)} max=${Math.round(Math.max(0, ...ms))}ms 5xx=${lat.filter((x) => x.s >= 500).length}`, byMax: Math.max(0, ...ms) };
}
const ls = [];
for (let i = 0; i < 30; i++) { const L = await mkUserLoggedIn(`lg${i}`); L.eid = await enrol(L.id, courseId); ls.push(L); }
for (const trial of [1, 2]) {
    const group = trial === 1 ? ls : await (async () => { const g = []; for (let i = 0; i < 30; i++) { const L = await mkUserLoggedIn(`lh${i}`); L.eid = await enrol(L.id, courseId); g.push(L); } return g; })();
    const s = await withBystander(() => Promise.all(group.map((L) => req('/api/quizzes', { method: 'POST', cookie: L.cookie, body: { quizId, answers: ['1', '1', '1'] } }))));
    const ms = s.out.map((r) => r.ms);
    rec(`L-0${trial}`, '30 different learners legacy POST /api/quizzes at once', JSON.stringify(tally(s.out)), s.out.every((r) => r.status === 200 || (r.status === 409 && code(r) === 'PROGRESS_BUSY')) && s.byMax < 1500, `${JSON.stringify(tally(s.out))} p50=${Math.round(pct(ms, 0.5))} max=${Math.round(Math.max(...ms))}ms wall=${Math.round(s.wall)}ms | bystander ${s.by}`);
    const ids = group.map((L) => L.eid);
    const sq = await one(`SELECT (SELECT COUNT(*) FROM quiz_attempts WHERE enrollment_id IN (?)) att, (SELECT COUNT(*) FROM certificates WHERE enrollment_id IN (?)) certs, (SELECT COUNT(*) FROM enrollments WHERE id IN (?) AND status='completed') done, (SELECT COUNT(*) FROM notifications WHERE type='COURSE_COMPLETED' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload_json,'$.enrollmentId')) AS UNSIGNED) IN (?)) ev`, [ids, ids, ids, ids]);
    const n200 = s.out.filter((r) => r.status === 200).length;
    rec(`L-0${trial}-sql`, 'each 200 = one attempt, one completion, one certificate, one event', JSON.stringify(sq), Number(sq.att) === n200 && Number(sq.certs) === n200 && Number(sq.done) === n200 && Number(sq.ev) === n200, `200s=${n200} ${JSON.stringify(sq)}`);
}
// a 409 must not burn the single attempt: retry the refused ones
{
    const refused = [];
    for (const L of ls) { const a = Number((await one('SELECT COUNT(*) n FROM quiz_attempts WHERE enrollment_id=?', [L.eid])).n); if (!a) refused.push(L); }
    if (refused.length) { const rr = await Promise.all(refused.map((L) => req('/api/quizzes', { method: 'POST', cookie: L.cookie, body: { quizId, answers: ['1', '1', '1'] } }))); rec('L-03', `retry of ${refused.length} refused legacy POSTs (maxAttempts=1)`, JSON.stringify(tally(rr)), rr.every((r) => r.status === 200 || (r.status === 409 && code(r) === 'PROGRESS_BUSY')), JSON.stringify(tally(rr))); }
    const again = await req('/api/quizzes', { method: 'POST', cookie: ls[0].cookie, body: { quizId, answers: ['1', '1', '1'] } });
    rec('L-04', 'second legacy POST after the only attempt', again, again.status === 409 || again.status === 403, ex(again, 120));
}
// regression: inactive enrolment
for (const [id, status, want] of [['R-01', 'suspended', 'NOT_ACTIVE'], ['R-02', 'cancelled', 'NOT_ACTIVE']]) {
    const L = await mkUserLoggedIn(`r${id}`); await enrol(L.id, courseId, { status });
    const a = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: L.cookie, body: {} });
    const p = await req('/api/quizzes', { method: 'POST', cookie: L.cookie, body: { quizId, answers: ['1', '1', '1'] } });
    rec(id, `${status} enrolment: start and legacy POST`, a, a.status === 403 && code(a) === want && p.status === 403 && code(p) === want, `start=${a.status}:${code(a)} legacy=${p.status}:${code(p)}`);
}
{
    const L = await mkUserLoggedIn('rwin'); await enrol(L.id, courseId, { start: new Date(Date.now() - 10 * 864e5), end: new Date(Date.now() - 864e5) });
    const a = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: L.cookie, body: {} });
    rec('R-03', 'window-ended enrolment: start', a, a.status === 403 && code(a) === 'LEARN_WINDOW_EXPIRED', `${a.status}:${code(a)}`);
}
// login 401 contract
const u1 = await login(`qa-r11-${RUN}-nobody`, 'Wrong-pass-123', { xff: '10.111.250.20' });
const u2 = await login(admin.username, 'Wrong-pass-123', { xff: '10.111.250.21' });
rec('R-04', 'login unknown vs existing wrong password: same 401 body, no cookie', u1, u1.status === 401 && u2.status === 401 && code(u1) === 'INVALID_CREDENTIALS' && u1.text === u2.text && !u1.setCookie.some((c) => /^lms_session=[^;]+/.test(c) && !/lms_session=;/.test(c)), `${u1.status}:${code(u1)} / ${u2.status}:${code(u2)} same=${u1.text === u2.text}`);
const h = await req('/api/health');
rec('R-05', 'health', h, h.status === 200 && h.data?.status === 'ok', h.text.slice(0, 80));
saveResults('l-legacy-regress');
