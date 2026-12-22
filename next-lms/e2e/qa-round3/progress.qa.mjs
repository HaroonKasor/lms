/*
 * QA round 3: every client path that can move learning progress / completion.
 *   - POST /api/learning/sections/:id/progress (validation, inflation, parallel CAS, time compression, access)
 *   - POST /api/content/progress (client-reported only)
 *   - POST /api/xapi/statements (completed verb)
 *   - PATCH /api/enrollments (status/progress)
 *   - PUT /api/lesson-packages/:id/progress {completed:true} (+ package answer secrecy, pending access)
 * Run from next-lms/ (dev server on :3000):  node e2e/qa-round3/progress.qa.mjs
 * Creates qa-r2-* learners (enrolments on 53/47/52), one lesson package "QA-R3 …" on course 53.
 * To prove the package path it binds seeded section 53 to that package for a few seconds and
 * restores sections.lesson_package_id = NULL in a finally block.
 */
import { check, note, summary, req, session, errCode, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { makeLearner, enrol, createdUsers } from '../qa-round2/fixtures.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const beacon = (cookie, sectionId, body) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body });
const lp = async (enrId, sectionId) => (await q('SELECT status, watched_seconds w, tracked_position_sec p, progress_percent pp FROM learning_progress WHERE enrollment_id=? AND section_id=?', [enrId, sectionId]))[0];
const enrRow = async (userId, courseId) => (await q('SELECT id, status, progress_percent p FROM enrollments WHERE user_id=? AND course_id=?', [userId, courseId]))[0];

// ---------------------------------------------------------------- section beacons
const L = await makeLearner('beacon');
const e53 = await enrol(L.cookie, 53, 53);
note('enrol 53', `${e53.status} ${errCode(e53) || ''}`);
const E = await enrRow(L.id, 53);
for (const [label, body] of [['string watchedDelta', { watchedDelta: '10' }], ['3601', { watchedDelta: 3601 }], ['negative', { watchedDelta: -1 }], ['extra key status', { watchedDelta: 1, status: 'completed' }],
    ['extra key completed', { watchedDelta: 1, completed: true }], ['percent 101', { watchedDelta: 1, percent: 101 }], ['ended "true"', { watchedDelta: 1, ended: 'true' }], ['array body', [1]], ['missing watchedDelta', {}]]) {
    const r = await beacon(L.cookie, 53, body);
    check(`beacon rejects ${label} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
for (const id of ['0', 'abc', '1.0', '-5', '999999999']) {
    const r = await beacon(L.cookie, id, { watchedDelta: 1 });
    check(`beacon bad section ${id} -> 404`, r.status === 404, `${r.status} ${errCode(r)}`);
}
const b1 = await beacon(L.cookie, 53, { watchedDelta: 3600, positionSec: 1344, durationSec: 30, percent: 100, ended: true });
check('first beacon: credit capped (<=20 s), not completed', b1.status === 200 && b1.data?.section?.watchedSeconds <= 20 && !b1.data?.section?.completed, `${b1.status} ${JSON.stringify(b1.data?.section)}`);
check('client durationSec cannot shrink a known duration', b1.data?.section?.durationSec === 1344, `durationSec=${b1.data?.section?.durationSec}`);
const b2 = await beacon(L.cookie, 53, { watchedDelta: 3600, ended: true });
check('immediate second beacon adds <= tolerance', b2.data?.section?.watchedSeconds - b1.data?.section?.watchedSeconds <= 4, `${b1.data?.section?.watchedSeconds}->${b2.data?.section?.watchedSeconds}`);
await sleep(4000);
const before = (await lp(E.id, 53))?.w ?? 0;
const par = await Promise.all(Array.from({ length: 8 }, () => beacon(L.cookie, 53, { watchedDelta: 300 })));
const afterPar = (await lp(E.id, 53))?.w ?? 0;
check('parallel x8 after 4 s: gain <= elapsed + 8*tolerance', afterPar - before <= 4 + 3 + 8 * 3 + 2, `statuses=${par.map((r) => `${r.status}${errCode(r) ? `:${errCode(r)}` : ''}`).join(',')} ${before}->${afterPar}`);
// time compression: one beacon every 3 s for ~30 s
const t0 = Date.now(); const w0 = (await lp(E.id, 53))?.w ?? 0;
let rl = 0;
for (let i = 0; i < 10; i += 1) { await sleep(3000); const r = await beacon(L.cookie, 53, { watchedDelta: 300 }); if (r.status === 429) rl += 1; }
const wall = (Date.now() - t0) / 1000; const gained = ((await lp(E.id, 53))?.w ?? 0) - w0;
note('time compression (beacon every 3 s)', `wall=${wall.toFixed(1)} s credited=${gained} s ratio=${(gained / wall).toFixed(2)} 429s=${rl}`);
check('credited time never exceeds 2.1x wall clock', gained <= wall * 2.1, `ratio=${(gained / wall).toFixed(2)}`);
const rlim = []; for (let i = 0; i < 22; i += 1) rlim.push((await beacon(L.cookie, 53, { watchedDelta: 0 })).status);
check('beacon rate limit 20/min -> 429', rlim.includes(429), rlim.slice(-4).join(','));
const stE = await enrRow(L.id, 53);
check('beacons did not complete the course', stE.status !== 'completed', JSON.stringify(stE));
// access
const media = await beacon(L.cookie, 54, { watchedDelta: 1 });
check('media course section -> 409 USE_MEDIA_PROGRESS (or 403 when not enrolled)', [409, 403].includes(media.status), `${media.status} ${errCode(media)}`);
const P = await makeLearner('pend');
await enrol(P.cookie, 47, 47);
const pend = await beacon(P.cookie, 47, { watchedDelta: 1 });
check('PENDING enrolment beacon -> 403', pend.status === 403, `${pend.status} ${errCode(pend)}`);
const notEnr = await beacon(P.cookie, 46, { watchedDelta: 1 });
check('not-enrolled beacon -> 403', notEnr.status === 403, `${notEnr.status} ${errCode(notEnr)}`);
const anon = await beacon(undefined, 53, { watchedDelta: 1 });
check('anonymous beacon -> 401', anon.status === 401, `${anon.status}`);

// ---------------------------------------------------------------- content/progress (client-reported only)
const C = await makeLearner('content');
await enrol(C.cookie, 53, 53);
const EC = await enrRow(C.id, 53);
const cp = await req('/api/content/progress', { method: 'POST', cookie: C.cookie, body: { contentId: '53', sectionId: 53, status: 'completed', progress: 100, completion: true, success: true, scoreRaw: 100, currentTime: 1344, duration: 1344 } });
const cpRow = await lp(EC.id, 53); const cpE = await enrRow(C.id, 53);
check('content/progress completed claim does not complete section or course', cpRow?.status !== 'completed' && cpE.status !== 'completed' && Number(cpE.p) < 100, `${cp.status} row=${JSON.stringify(cpRow)} enr=${JSON.stringify(cpE)}`);
const cpOther = await req('/api/content/progress', { method: 'POST', cookie: C.cookie, body: { contentId: '46', sectionId: 46, status: 'in_progress', progress: 50 } });
check('content/progress on not-enrolled course -> 403', cpOther.status === 403, `${cpOther.status}`);
const cpGetOther = await req('/api/content/progress?sectionId=53', { cookie: P.cookie });
check('content/progress GET does not show other learners rows', !JSON.stringify(cpGetOther.data || {}).includes(`"enrollmentId":${EC.id}`), `${cpGetOther.status}`);

// ---------------------------------------------------------------- xAPI self-report
const xs = await req('/api/xapi/statements', { method: 'POST', cookie: C.cookie, body: { id: crypto.randomUUID(), verb: { id: 'http://adlnet.gov/expapi/verbs/completed' }, object: { id: 'https://goskillup.local/content/53', objectType: 'Activity' }, result: { completion: true, success: true, score: { scaled: 1 } }, context: { extensions: { 'https://goskillup.local/section-id': 53 } } } });
const xE = await enrRow(C.id, 53); const xRow = await lp(EC.id, 53);
check('xAPI completed statement on a non-TinCan section does not complete', xE.status !== 'completed' && xRow?.status !== 'completed', `${xs.status} ${errCode(xs) || xs.data?.reason || ''} enr=${xE.status}`);
const xGet = await req('/api/xapi/statements', { cookie: C.cookie });
const xActors = JSON.stringify(xGet.data || {}).match(/mailto:[^"]+/g) || [];
check('xAPI GET as learner shows only own actor', xActors.every((m) => m.includes(C.email) || m.includes(C.username)), `${xGet.status} actors=${[...new Set(xActors)].length}`);

// ---------------------------------------------------------------- legacy PATCH (F1)
for (const body of [{ id: EC.id, status: 'COMPLETED' }, { id: EC.id, progress: 99 }, { id: EC.id, status: 'LEARNING', progress: 100 }]) {
    const r = await req('/api/enrollments', { method: 'PATCH', cookie: C.cookie, body });
    const e = await enrRow(C.id, 53);
    check(`learner PATCH ${JSON.stringify(body).slice(0, 40)} cannot complete or raise progress`, e.status !== 'completed' && Number(e.p) < 50, `${r.status} ${errCode(r) || ''} db=${JSON.stringify(e)}`);
}

// ---------------------------------------------------------------- lesson package
const pk = await req('/api/admin/lesson-packages', { method: 'POST', cookie: admin, body: { title: `QA-R3 package ${Date.now()}`, courseId: 53 } });
const pkgId = pk.data?.package?.id ?? pk.data?.id;
check('admin creates package on course 53', [200, 201].includes(pk.status) && pkgId, `${pk.status} ${errCode(pk) || ''}`);
const pg1 = await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# บทนำ\n<script>alert(1)</script><img src=x onerror=alert(1)> [x](javascript:alert(1))' } });
const pg2 = await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'quiz', questions: [{ type: 'single', question: 'ข้อใดถูก', options: ['ก', 'ข', 'ค'], correctAnswers: ['ข'], feedback: 'เพราะ ข' }] } });
const pub = await req(`/api/admin/lesson-packages/${pkgId}/publish`, { method: 'POST', cookie: admin });
check('package pages + publish', [200, 201].includes(pg1.status) && [200, 201].includes(pg2.status) && pub.status === 200, `${pg1.status}/${pg2.status}/${pub.status} ${errCode(pub) || ''}`);
const lg = await req(`/api/lesson-packages/${pkgId}`, { cookie: C.cookie });
check('learner package GET has no correct answers', lg.status === 200 && !/correctAnswers|"correct"|isCorrect/.test(lg.text), `${lg.status} ${(lg.text.match(/correctAnswers|"correct"|isCorrect/) || ['clean'])[0]}`);
check('package markdown has no raw script/onerror/javascript:', !/<script|onerror=|javascript:/i.test(lg.text), (lg.text.match(/<script|onerror=|javascript:/i) || ['clean'])[0]);
const pend2 = await req(`/api/lesson-packages/${pkgId}`, { cookie: P.cookie });
note('PENDING (course 47) learner on a course-53 package', `${pend2.status} ${errCode(pend2) || ''}`);
const P53 = await makeLearner('pend53');
await enrol(P53.cookie, 53, 53);
await q("UPDATE enrollments SET status='pending' WHERE user_id=? AND course_id=53", [P53.id]);
const pendPkg = await req(`/api/lesson-packages/${pkgId}`, { cookie: P53.cookie });
check('PENDING learner on the package course is refused', pendPkg.status === 403, `${pendPkg.status} ${errCode(pendPkg) || ''}`);
const quizPage = (lg.data?.package?.pages || lg.data?.pages || []).find((p) => p.type === 'quiz');
const qid = quizPage?.questions?.[0]?.id;
const tries = [];
for (const opt of ['ก', 'ข', 'ค']) { const r = await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: C.cookie, body: { pageId: quizPage?.id, answers: { [qid]: [opt] } } }); tries.push(`${opt}:${r.status}:${r.data?.correct}`); }
note('package answer oracle (no limit; score = last try)', tries.join(' '));
for (const [label, body] of [['answers string', { pageId: quizPage?.id, answers: 'ข' }], ['pageId string', { pageId: String(quizPage?.id), answers: {} }], ['foreign page', { pageId: 1, answers: {} }]]) {
    const r = await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: C.cookie, body });
    check(`package answer rejects ${label}`, r.status >= 400 && r.status < 500, `${r.status} ${errCode(r)}`);
}
for (const img of ['..%2F..%2F.env.local', '../../.env.local', '00000000-0000-0000-0000-000000000000.png', 'x.svg']) {
    const r = await req(`/api/lesson-packages/${pkgId}/images/${img}`, { cookie: C.cookie, json: false });
    check(`package image ${img.slice(0, 20)} -> 404`, r.status === 404 || r.status === 400, `${r.status}`);
}
// self-complete through package progress, with section 53 temporarily bound to the package
try {
    await q('UPDATE sections SET lesson_package_id=? WHERE id=53 AND lesson_package_id IS NULL', [pkgId]);
    const done = await req(`/api/lesson-packages/${pkgId}/progress`, { method: 'PUT', cookie: C.cookie, body: { currentPage: 1, completed: true } });
    const afterRow = await lp(EC.id, 53); const afterE = await enrRow(C.id, 53);
    note('PUT package progress {currentPage:1, completed:true} without answering', `${done.status} row=${JSON.stringify(afterRow)} enr=${JSON.stringify(afterE)}`);
    const nudge = await beacon(C.cookie, 53, { watchedDelta: 1 });
    const finalE = await enrRow(C.id, 53);
    const cert = (await q('SELECT c.id, c.status FROM certificates c WHERE c.enrollment_id=?', [EC.id]))[0];
    check('package completed:true without quiz/time does not complete the section or course', afterRow?.status !== 'completed' && finalE.status !== 'completed' && Number(afterE.p) < 100, `section=${afterRow?.status} enrolment=${finalE.status}/${finalE.p} cert=${JSON.stringify(cert || null)} nudge=${nudge.status}`);
} finally {
    await q('UPDATE sections SET lesson_package_id=NULL WHERE id=53 AND lesson_package_id=?', [pkgId]);
}
const restored = (await q('SELECT lesson_package_id FROM sections WHERE id=53'))[0];
note('section 53 lesson_package_id restored', JSON.stringify(restored));
console.log(`\nCreated: package ${pkgId} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
