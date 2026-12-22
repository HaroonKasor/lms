/*
 * QA round 5 (copy of the round-4 script, run with QA_TAG=r5): N1/N7 re-attack. Every way to complete a lesson package (and its course) without real
 * reading and a passing first-answer score.
 * Technique refs: OWASP WSTG-BUSL-04 (process timing), WSTG-BUSL-06 (circumvention of work flows),
 * WSTG-BUSL-05 (function use limits) — https://owasp.org/www-project-web-security-testing-guide/
 * Run from next-lms/ (dev server on :3000):  QA_TAG=r5 node e2e/qa-round5/package-n1.qa.mjs
 * Creates: an admin-owned QA course + round (QA-R5-*), a package on it, a lesson section bound to it
 * (direct DB insert on the QA course only; no API exists), qa-r5-* learners.
 */
import { check, note, summary, req, errCode, sleep } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, enrol } from '../qa-round2/fixtures.mjs';
import { makeCourse, makeRound, addSection } from '../qa-round4/course-fixture.mjs';
import { makeR4Learner } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const { id: courseId, admin } = await makeCourse('pkg');
const roundId = await makeRound(courseId);
const pk = await req('/api/admin/lesson-packages', { method: 'POST', cookie: admin, body: { title: 'QA-R5 package', courseId } });
const pkgId = pk.data?.package?.id ?? pk.data?.id;
await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# หน้า 1' } });
await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# หน้า 2' } });
await req(`/api/admin/lesson-packages/${pkgId}/pages`, { method: 'POST', cookie: admin, body: { type: 'quiz', questions: [
    { type: 'single', question: 'ข้อ 1', options: ['ก', 'ข'], correctAnswers: ['ข'] },
    { type: 'single', question: 'ข้อ 2', options: ['ก', 'ข'], correctAnswers: ['ก'] }] } });
const pub = await req(`/api/admin/lesson-packages/${pkgId}/publish`, { method: 'POST', cookie: admin });
const sectionId = await addSection(courseId, { lessonPackageId: pkgId });
check('setup: QA course, round, package (2 content + 1 quiz page), bound section', pub.status === 200 && sectionId, `course=${courseId} round=${roundId} pkg=${pkgId} publish=${pub.status} section=${sectionId}`);

const put = (cookie, body) => req(`/api/lesson-packages/${pkgId}/progress`, { method: 'PUT', cookie, body });
const enrRow = async (userId) => (await q('SELECT id, status, progress_percent p FROM enrollments WHERE user_id=? AND course_id=?', [userId, courseId]))[0];
const secRow = async (enrId) => (await q('SELECT status, watched_seconds w FROM learning_progress WHERE enrollment_id=? AND section_id=?', [enrId, sectionId]))[0];
const notDone = async (label, u) => {
    const e = await enrRow(u.id); const s = await secRow(e.id);
    check(label, e.status !== 'completed' && Number(e.p) < 100 && s?.status !== 'completed', `enrol=${e.status}/${e.p} section=${JSON.stringify(s || null)}`);
};

// A: client completed flag, huge delta, parallel beacons, page skipping
const A = await makeR4Learner('pkga'); await enrol(A.cookie, courseId, roundId);
const g = await req(`/api/lesson-packages/${pkgId}`, { cookie: A.cookie });
const pages = g.data?.package?.pages || g.data?.pages || [];
const quiz = pages.find((p) => p.type === 'quiz');
check('learner GET hides answer keys', g.status === 200 && !/correctAnswers|"correct"/.test(g.text), `${g.status}`);
const tA = Date.now();
const p1 = await put(A.cookie, { currentPage: 1, completed: true, watchedDelta: 3600 });
check('first beacon with completed:true + watchedDelta 3600 -> not completed', p1.status === 200 && p1.data?.progress?.completed === false && p1.data?.progress?.contentRead === false, `${p1.status} ${JSON.stringify(p1.data?.progress)}`);
await sleep(3000);
const par = await Promise.all(Array.from({ length: 10 }, () => put(A.cookie, { currentPage: 1, watchedDelta: 600 })));
note('parallel x10 beacons after 3 s', par.map((r) => `${r.status}${errCode(r) ? `:${errCode(r)}` : ''}`).join(','));
const st = await q('SELECT quiz_answers qa FROM lesson_progress WHERE user_id=? AND package_id=?', [A.id, pkgId]);
const stObj = typeof st[0].qa === 'string' ? JSON.parse(st[0].qa) : st[0].qa;
const credited = Object.values(stObj?.pages || {}).reduce((s, v) => s + Number(v), 0);
const wallA = (Date.now() - tA) / 1000;
check('parallel beacons credit <= wall clock since the first beacon', credited <= wallA + 0.5, `credited=${credited} wall=${wallA.toFixed(2)} pages=${JSON.stringify(stObj?.pages)}`);
const skip = await put(A.cookie, { currentPage: 3, watchedDelta: 600 });
check('jump to the last page does not mark content read', skip.data?.progress?.contentRead === false, JSON.stringify(skip.data?.progress));
for (const [label, body] of [['currentPage 0', { currentPage: 0 }], ['currentPage 4', { currentPage: 4 }], ['watchedDelta -1', { currentPage: 1, watchedDelta: -1 }], ['watchedDelta "9"', { currentPage: 1, watchedDelta: '9' }], ['extra key', { currentPage: 1, score: 100 }], ['completed "true"', { currentPage: 1, completed: 'true' }]]) {
    const r = await put(A.cookie, body);
    check(`beacon rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
}
// API-only answers, all correct, before reading
const qs = quiz?.questions || [];
const right = { [qs[0]?.id]: ['ข'], [qs[1]?.id]: ['ก'] };
const ans = await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: A.cookie, body: { pageId: quiz?.id, answers: right } });
check('all-correct answers without reading -> not completed', ans.status === 200 && ans.data?.completed === false, `${ans.status} ${JSON.stringify(ans.data).slice(0, 160)}`);
await notDone('course not completed / not 100 after API-only answers', A);

// B: replay answers — first wrong, then right
const B = await makeR4Learner('pkgb'); await enrol(B.cookie, courseId, roundId);
const wrong = { [qs[0]?.id]: ['ก'], [qs[1]?.id]: ['ข'] };
await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: B.cookie, body: { pageId: quiz?.id, answers: wrong } });
const replay = await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: B.cookie, body: { pageId: quiz?.id, answers: right } });
check('replaying correct answers does not raise the first-answer score', replay.data?.score === 0, `score=${replay.data?.score}`);
const parAns = await Promise.all([wrong, right, right, right].map((a) => req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: B.cookie, body: { pageId: quiz?.id, answers: a } })));
check('parallel answers keep score 0', parAns.every((r) => r.data?.score === 0), parAns.map((r) => r.data?.score).join(','));

// C: other progress paths on the package section
const C = await makeR4Learner('pkgc'); await enrol(C.cookie, courseId, roundId);
const sb = (body) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie: C.cookie, body });
const s1 = await sb({ watchedDelta: 3600 });
note('section beacon on a package section (1st)', `${s1.status} ${errCode(s1) || ''} ${JSON.stringify(s1.data?.section || {})}`);
await sleep(12000);
const s2 = await sb({ watchedDelta: 3600 });
note('section beacon on a package section (after 12 s)', `${s2.status} ${errCode(s2) || ''} ${JSON.stringify(s2.data?.section || {})} course=${JSON.stringify(s2.data?.course || {})}`);
await sleep(20000);
const s3 = await sb({ watchedDelta: 3600 });
note('section beacon on a package section (after 32 s)', `${s3.status} ${errCode(s3) || ''} ${JSON.stringify(s3.data?.section || {})} course=${JSON.stringify(s3.data?.course || {})}`);
await notDone('section beacon path cannot complete a package section (no reading, no quiz)', C);
const cp = await req('/api/content/progress', { method: 'POST', cookie: C.cookie, body: { contentId: String(courseId), sectionId, status: 'completed', progress: 100, completion: true, success: true } });
note('content/progress completed claim on package section', `${cp.status}`);
await notDone('content/progress cannot complete a package section', C);
const pe = await req('/api/enrollments', { method: 'PATCH', cookie: C.cookie, body: { id: (await enrRow(C.id)).id, status: 'COMPLETED' } });
check('legacy PATCH COMPLETED refused', pe.status === 403 || pe.status === 409, `${pe.status} ${errCode(pe)}`);

// D: honest path — read 2 pages >= 10 s each, pass the quiz — completes, course recomputed (not forced)
const D = await makeR4Learner('pkgd'); await enrol(D.cookie, courseId, roundId);
await put(D.cookie, { currentPage: 1 }); await sleep(11000);
await put(D.cookie, { currentPage: 2 }); await sleep(11000);
const last = await put(D.cookie, { currentPage: 3 });
const pass = await req(`/api/lesson-packages/${pkgId}/answer`, { method: 'POST', cookie: D.cookie, body: { pageId: quiz?.id, answers: right } });
const eD = await enrRow(D.id);
check('honest read + pass completes the package', last.data?.progress?.contentRead === true && pass.data?.completed === true, `${JSON.stringify(last.data?.progress)} answer=${JSON.stringify(pass.data).slice(0, 120)}`);
note('course after honest completion (single trackable section)', JSON.stringify(eD));
console.log(`\nCreated: course ${courseId} round ${roundId} package ${pkgId} section ${sectionId} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
