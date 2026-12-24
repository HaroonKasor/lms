/*
 * QA round 11 / A: atomic submit. A separate MySQL session holds row locks so the
 * submit transaction cannot finish; SQL must then show nothing half-written, and a
 * retry must succeed once with exactly one certificate and one COURSE_COMPLETED.
 */
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, TAG, ex } from './lib.mjs';
import { withDb } from '../phase7/lib/core.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = await mkUserLoggedIn('aadm', { roles: ['ADMIN'] });
const courseId = await mkCourse({ extra: { has_certificate: 1, certificate_mode: 'auto' } });
const sectionId = Number((await sql("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public) VALUES (?, 'qa-r11 quiz', 1, 'quiz', 1, 1)", [courseId])).insertId);
const qr = await req('/api/quizzes', { method: 'POST', cookie: admin.cookie, body: { courseId, sectionId, title: `${TAG} atomic`, passingScore: 60, maxAttempts: null, timeLimit: 0, questions: Array.from({ length: 4 }, (_, i) => ({ question: `ข้อ ${i + 1}`, options: ['ก', 'ข', 'ค'], correctAnswer: 1 })) } });
const qid = Number(qr.data?.quiz?.id);
if (!qid) throw new Error(`quiz create ${qr.status}`);
const keys = async (attId) => new Map((await sql('SELECT id, answer_key k FROM quiz_attempt_questions WHERE attempt_id=?', [attId])).map((x) => [String(x.id), (typeof x.k === 'string' ? JSON.parse(x.k) : x.k)?.correct?.[0]]));
const answers = (att, km, right) => att.questions.map((q) => ({ questionId: q.id, response: { optionId: right ? km.get(String(q.id)) : q.options.find((o) => o.id !== km.get(String(q.id))).id } }));
const snap = async (attId, eid) => ({
    att: await one('SELECT submitted_at s, score, passed, timed_out t, CAST(answers_json AS CHAR) j FROM quiz_attempts WHERE id=?', [attId]),
    qs: (await sql('SELECT id, CAST(response AS CHAR) r, is_correct c, points_awarded p, answered_at a FROM quiz_attempt_questions WHERE attempt_id=? ORDER BY id', [attId])).map((x) => `${x.id}:${x.r}:${x.c}:${x.p}:${x.a}`).join('|'),
    enr: await one('SELECT status, completed_at c, progress_percent p FROM enrollments WHERE id=?', [eid]),
    certs: Number((await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [eid])).n),
    events: Number((await one("SELECT COUNT(*) n FROM notifications WHERE type='COURSE_COMPLETED' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload_json,'$.enrollmentId')) AS UNSIGNED)=?", [eid])).n),
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function lockCase(id, label, lockSql) {
    const L = await mkUserLoggedIn(`a${id}`); const eid = await enrol(L.id, courseId);
    const st = await req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: L.cookie, body: {} });
    const att = st.data?.attempt; const km = await keys(att.id);
    const sv = await req(`/api/quizzes/attempts/${att.id}/answers`, { method: 'PUT', cookie: L.cookie, body: { answers: answers(att, km, false) } });
    const before = await snap(att.id, eid);
    // other learners, to submit while the lock is held
    const others = [];
    for (let i = 0; i < 4; i++) { const O = await mkUserLoggedIn(`a${id}o${i}`); const oe = await enrol(O.id, courseId); const os = await req(`/api/quizzes/${qid}/attempts`, { method: 'POST', cookie: O.cookie, body: {} }); others.push({ O, oe, att: os.data.attempt, km: await keys(os.data.attempt.id) }); }
    let held = 0;
    const holder = withDb(async (conn) => {
        await conn.beginTransaction();
        await conn.query(lockSql, [lockSql.includes('enrollments') ? eid : att.id]);
        held = Date.now();
        await sleep(16000);
        await conn.rollback();
    });
    while (!held) await sleep(20);
    const t0 = Date.now();
    const subP = req(`/api/quizzes/attempts/${att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(att, km, true) } });
    await sleep(300);
    const dupe = await req(`/api/quizzes/attempts/${att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(att, km, true) } });
    const otherRs = await Promise.all(others.map((o) => req(`/api/quizzes/attempts/${o.att.id}/submit`, { method: 'POST', cookie: o.O.cookie, body: { answers: answers(o.att, o.km, true) } })));
    const by = await req('/api/auth/me', { cookie: admin.cookie });
    const sub = await subP;
    const subMs = Date.now() - t0;
    await holder;
    await sleep(2500);
    // unrelated traffic that could reuse a leaked connection, then re-check
    await Promise.all(Array.from({ length: 12 }, () => req('/api/catalog/courses')));
    const after = await snap(att.id, eid);
    rec(`${id}-1`, `${label}: submit while the lock is held fails with a coded error`, sub, sub.status >= 400 && sub.status !== 500 && Boolean(code(sub)), `${sub.status} ${code(sub)} after ${subMs}ms; setup start=${st.status} save=${sv.status}`);
    rec(`${id}-2`, `${label}: same learner's second submit during the hold`, dupe, dupe.status === 409 && code(dupe) === 'PROGRESS_BUSY', `${dupe.status} ${code(dupe)} in ${Math.round(dupe.ms)}ms`);
    rec(`${id}-3`, `${label}: other learners submit normally during the hold; bystander ok`, otherRs.map((r) => r.status).join(','), otherRs.every((r) => r.status === 200) && by.status === 200 && by.ms < 1500, `others=${otherRs.map((r) => `${r.status}/${Math.round(r.ms)}`).join(' ')} bystander=${by.status}/${Math.round(by.ms)}ms`);
    rec(`${id}-4`, `${label}: SQL after the failed submit equals the autosaved state`, same(before, after) ? 'unchanged' : 'CHANGED', same(before, after) && before.att.s === null && after.certs === 0 && after.events === 0, `before=${JSON.stringify(before).slice(0, 260)} | after=${JSON.stringify(after).slice(0, 260)}`);
    const retry = await req(`/api/quizzes/attempts/${att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(att, km, true) } });
    const done = await snap(att.id, eid);
    rec(`${id}-5`, `${label}: retry succeeds once: passed, completed, 1 certificate, 1 COURSE_COMPLETED`, retry, retry.status === 200 && retry.data?.attempt?.result?.passed === true && done.att.s && done.enr.status === 'completed' && done.certs === 1 && done.events === 1, `${retry.status} score=${done.att.score} enr=${done.enr.status} certs=${done.certs} events=${done.events} cert=${JSON.stringify(retry.data?.attempt?.result?.certificate)}`);
    const again = await Promise.all([1, 2, 3].map(() => req(`/api/quizzes/attempts/${att.id}/submit`, { method: 'POST', cookie: L.cookie, body: { answers: answers(att, km, false) } })));
    const final = await snap(att.id, eid);
    rec(`${id}-6`, `${label}: 3 more submits with other answers do not rewrite`, again.map((r) => r.status).join(','), again.every((r) => r.status === 200 || (r.status === 409 && code(r) === 'PROGRESS_BUSY')) && same(done, final), `${again.map((r) => `${r.status}${code(r) ? ':' + code(r) : ''}`).join(',')} unchanged=${same(done, final)}`);
    return { eid, att };
}
await lockCase('A1', 'lock on the attempt question rows (fails after the claim)', 'SELECT id FROM quiz_attempt_questions WHERE attempt_id=? FOR UPDATE');
await lockCase('A2', 'lock on the enrolment row', 'SELECT id FROM enrollments WHERE id=? FOR UPDATE');
// any transaction left open by the app after the timeouts?
const trx = await sql("SELECT COUNT(*) n, MAX(TIMESTAMPDIFF(SECOND, trx_started, NOW())) age FROM information_schema.INNODB_TRX");
rec('A-9', 'no InnoDB transaction left open afterwards', JSON.stringify(trx[0]), Number(trx[0].n) === 0, JSON.stringify(trx[0]));
saveResults('a-atomic');
