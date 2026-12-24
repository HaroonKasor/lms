// Required environment variables: QA_PASSWORD.
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 6: new/stable surfaces since r5.
 *  A. companions GET (enrolment rule, preview, states).                         (WSTG-ATHZ-02/04)
 *  B. package progress POST / sendBeacon (same-origin, <=4KB, 415, credit).      (WSTG-SESS-05 CSRF, WSTG-BUSL-04)
 *  C. package in-use / published / unpublish / snapshot immutability + stable ids.(WSTG-BUSL-06/07)
 *  D. book file metadata (malicious filenames), cover DELETE, BOOK_IN_USE, PATCH PDF.(WSTG-INPV / BUSL-09)
 *  E. QR {token, cohortId}: ROUND_REQUIRED, INVALID_ROUND, foreign round, idempotency, rate.(WSTG-ATHZ-04/BUSL-06)
 *  F. enrollments scope=all paging/filter; instructor GET only + scope.          (WSTG-ATHZ-02/04)
 *  G. bank/quiz in-use, exam-set drafts, getQuiz stems (no learner answers).     (WSTG-ATHZ-04)
 *  H. r5 fixes: questionnaire results/ownership, audit paging, PASSWORD_UNCHANGED, role=evil.
 * Refs: https://owasp.org/www-project-web-security-testing-guide/
 * Run from next-lms/ (dev server):  QA_TAG=r6 node e2e/qa-round6/r6-new.qa.mjs
 * All fixtures are QA-R6-* / qa-r6-*. Seeded data read-only.
 */
import { BASE, check, note, summary, req, session, login, errCode, uniq, sleep, sensitiveKeys } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers, enrol } from '../qa-round2/fixtures.mjs';
import { makeCourse, makeRound, addSection } from '../qa-round4/course-fixture.mjs';
import { makeR4Learner as makeLearner, makeR4Instructor as makeInstructor } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const PDF = Buffer.from('%PDF-1.4\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type /Page >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const enrRow = async (u, c) => (await q('SELECT id, status, progress_percent p FROM enrollments WHERE user_id=? AND course_id=?', [u, c]))[0];
async function makePackage(courseId, pages) {
    const id = (await req('/api/admin/lesson-packages', { method: 'POST', cookie: admin, body: { title: 'QA-R6 pkg', courseId } })).data?.package?.id;
    for (const p of pages) await req(`/api/admin/lesson-packages/${id}/pages`, { method: 'POST', cookie: admin, body: p });
    await req(`/api/admin/lesson-packages/${id}/publish`, { method: 'POST', cookie: admin });
    return id;
}
async function makeBook(cookie = admin, visibility = 'public_learners', filename = 'b.pdf') {
    const id = (await req('/api/admin/books', { method: 'POST', cookie, body: { title: 'QA-R6 book', author: 'qa', visibility } })).data?.book?.id;
    const fd = new FormData(); fd.append('pdf', new Blob([PDF], { type: 'application/pdf' }), filename);
    const up = await fetch(`${BASE}/api/admin/books/${id}/upload`, { method: 'POST', headers: { cookie }, body: fd });
    const upj = (await up.json().catch(() => ({}))).book || {};
    await req(`/api/admin/books/${id}/publish`, { method: 'POST', cookie });
    return { id, upload: upj };
}

// ================================================================ A. companions
const instrOwn = await makeInstructor('compi'); const instrOther = await makeInstructor('compx');
const { id: cC } = await makeCourse('comp', { instructorIds: [36, instrOwn.id] });
const rOpen = await makeRound(cC); const rAppr = await makeRound(cC, { approval: 'admin' }); const rPast = await makeRound(cC, { learnStart: -30, learnEnd: -1 });
const pkgC = await makePackage(cC, [{ type: 'content', markdown: '# น.1' }]);
await addSection(cC, { lessonPackageId: pkgC });
const bookC = (await makeBook()).id; await req(`/api/admin/books/${bookC}/courses`, { method: 'PUT', cookie: admin, body: { courseIds: [cC] } });
const active = await makeLearner('comp'); await enrol(active.cookie, cC, rOpen);
const pend = await makeLearner('compp'); await enrol(pend.cookie, cC, rAppr);
const rej = await makeLearner('compr'); await enrol(rej.cookie, cC, rAppr);
await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: admin, body: { ids: [(await enrRow(rej.id, cC)).id], status: 'rejected', reason: 'qa' } });
const exp = await makeLearner('compe'); await enrol(exp.cookie, cC, rPast);
const out = await makeLearner('compo');

for (const [label, cookie, expect] of [['active learner', active.cookie, 200], ['pending', pend.cookie, 403], ['rejected', rej.cookie, 403], ['expired window', exp.cookie, 403], ['outsider', out.cookie, 403], ['admin preview', admin, 200], ['own instructor preview', instrOwn.cookie, 200], ['other instructor', instrOther.cookie, 403], ['anonymous', undefined, 401]]) {
    const r = await req(`/api/courses/${cC}/companions`, { cookie });
    const ok = r.status === expect;
    check(`companions ${label} -> ${expect}`, ok, `${r.status} ${errCode(r) || ''}`);
    if (label === 'admin preview') check('preview has progress:null and no sensitive keys', (r.data?.packages || []).every((p) => p.progress === null) && ![...sensitiveKeys(r.data)].length, JSON.stringify(r.data).slice(0, 120));
}
for (const id of ['abc', '0', '999999', '53.0']) {
    const r = await req(`/api/courses/${id}/companions`, { cookie: admin });
    check(`companions bad id ${id} -> 404`, r.status === 404, `${r.status} ${errCode(r)}`);
}

// ================================================================ B. package progress POST / sendBeacon
const bpkg = await makePackage(cC, [{ type: 'content', markdown: '# น.1' }, { type: 'content', markdown: '# น.2' }]);
const sB = await addSection(cC, { lessonPackageId: bpkg });
const beaconPost = (cookie, body, headers) => req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie, headers, body });
const ORIGIN = BASE;
const noOrigin = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie: active.cookie, headers: { 'content-type': 'application/json' }, body: { currentPage: 1 } });
check('package POST without Origin/Sec-Fetch-Site -> 403 CROSS_SITE_REQUEST', noOrigin.status === 403 && errCode(noOrigin) === 'CROSS_SITE_REQUEST', `${noOrigin.status} ${errCode(noOrigin)}`);
const evil = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie: active.cookie, headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: { currentPage: 1 } });
check('package POST cross-origin -> 403', evil.status === 403, `${evil.status} ${errCode(evil)}`);
const okBeacon = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie: active.cookie, headers: { origin: ORIGIN, 'content-type': 'text/plain' }, raw: JSON.stringify({ currentPage: 1 }) });
check('package POST same-origin text/plain (sendBeacon) -> 200', okBeacon.status === 200, `${okBeacon.status} ${errCode(okBeacon)}`);
const badType = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie: active.cookie, headers: { origin: ORIGIN, 'content-type': 'application/xml' }, raw: '<x/>' });
check('package POST other content-type -> 415', badType.status === 415, `${badType.status} ${errCode(badType)}`);
const big = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'POST', cookie: active.cookie, headers: { origin: ORIGIN, 'content-type': 'application/json' }, raw: JSON.stringify({ currentPage: 1, watchedDelta: 1, pad: 'x'.repeat(5000) }) });
check('package POST >4KB -> 413/400', big.status === 413 || big.status === 400, `${big.status} ${errCode(big)}`);
const putV = await req(`/api/lesson-packages/${bpkg}/progress`, { method: 'PUT', cookie: active.cookie, body: { currentPage: 1 } });
check('package PUT still works (no same-origin requirement)', putV.status === 200, `${putV.status} ${errCode(putV)}`);

// ================================================================ C. package in-use / published / snapshot
const delPub = await req(`/api/admin/lesson-packages/${bpkg}`, { method: 'DELETE', cookie: admin });
check('DELETE a published in-use package -> 409', delPub.status === 409 && ['PACKAGE_IN_USE', 'PACKAGE_PUBLISHED'].includes(errCode(delPub)), `${delPub.status} ${errCode(delPub)}`);
const unpubInUse = await req(`/api/admin/lesson-packages/${bpkg}/unpublish`, { method: 'POST', cookie: admin });
check('unpublish an in-use package -> 409 PACKAGE_IN_USE', unpubInUse.status === 409 && errCode(unpubInUse) === 'PACKAGE_IN_USE', `${unpubInUse.status} ${errCode(unpubInUse)}`);
// snapshot immutability: a published package with a quiz; learner answers; admin edits the quiz; learner keeps the published copy
const { id: cS } = await makeCourse('snap');
const rS = await makeRound(cS);
const spkg = (await req('/api/admin/lesson-packages', { method: 'POST', cookie: admin, body: { title: 'QA-R6 snap', courseId: cS } })).data?.package?.id;
await req(`/api/admin/lesson-packages/${spkg}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# น.1' } });
const qpage = await req(`/api/admin/lesson-packages/${spkg}/pages`, { method: 'POST', cookie: admin, body: { type: 'quiz', questions: [{ type: 'single', question: 'เดิม', options: ['ก', 'ข'], correctAnswers: ['ข'] }] } });
const qPageId = qpage.data?.page?.id; const qQId = qpage.data?.page?.questionIds?.[0];
await req(`/api/admin/lesson-packages/${spkg}/publish`, { method: 'POST', cookie: admin });
await addSection(cS, { lessonPackageId: spkg });
const sl = await makeLearner('snap'); await enrol(sl.cookie, cS, rS);
const lg = await req(`/api/lesson-packages/${spkg}`, { cookie: sl.cookie });
const lqid = (lg.data?.package?.pages || lg.data?.pages || []).find((p) => p.type === 'quiz')?.questions?.[0]?.id;
const a1 = await req(`/api/lesson-packages/${spkg}/answer`, { method: 'POST', cookie: sl.cookie, body: { pageId: (lg.data?.package?.pages || lg.data?.pages).find((p) => p.type === 'quiz').id, answers: { [lqid]: ['ข'] } } });
check('snapshot: learner question id matches published; first answer correct', a1.status === 200 && a1.data?.score === 100, `${a1.status} score=${a1.data?.score} qid=${lqid}`);
// admin edits the quiz (keep the same question id but flip the key, add a new one)
const edit = await req(`/api/admin/lesson-packages/${spkg}/pages/${qPageId}`, { method: 'PATCH', cookie: admin, body: { type: 'quiz', questions: [{ id: qQId, type: 'single', question: 'แก้แล้ว', options: ['ก', 'ข'], correctAnswers: ['ก'] }, { type: 'single', question: 'ใหม่', options: ['ก', 'ข'], correctAnswers: ['ก'] }] } });
const lg2 = await req(`/api/lesson-packages/${spkg}`, { cookie: sl.cookie });
const stillPublished = (lg2.data?.package?.pages || lg2.data?.pages || []).find((p) => p.type === 'quiz');
check('learner still sees the published snapshot while the draft is edited', edit.status === 200 && stillPublished?.questions?.length === 1 && stillPublished.questions[0].id === lqid, `edit=${edit.status} qCount=${stillPublished?.questions?.length} id=${stillPublished?.questions?.[0]?.id}`);
const a2 = await req(`/api/lesson-packages/${spkg}/answer`, { method: 'POST', cookie: sl.cookie, body: { pageId: stillPublished.id, answers: { [lqid]: ['ข'] } } });
check('grading uses the snapshot key (first answer survives the edit)', a2.status === 200 && a2.data?.score === 100, `${a2.status} score=${a2.data?.score}`);
const foreignQ = await req(`/api/lesson-packages/${spkg}/answer`, { method: 'POST', cookie: sl.cookie, body: { pageId: stillPublished.id, answers: { 999999999: ['ก'] } } });
check('answer with a foreign question id -> 400', foreignQ.status === 400, `${foreignQ.status} ${errCode(foreignQ)}`);
const dupQ = await req(`/api/lesson-packages/${spkg}/answer`, { method: 'POST', cookie: sl.cookie, body: { pageId: stillPublished.id, answers: { [lqid]: ['ก', 'ข', 'ก'] } } });
note('answer with duplicate option values', `${dupQ.status} ${errCode(dupQ) || ''}`);
const pubAgain = await req(`/api/admin/lesson-packages/${spkg}/publish`, { method: 'POST', cookie: admin });
const lg3 = await req(`/api/lesson-packages/${spkg}`, { cookie: sl.cookie });
const afterRepub = (lg3.data?.package?.pages || lg3.data?.pages || []).find((p) => p.type === 'quiz');
note('after re-publish the snapshot updates', `${pubAgain.status} qCount=${afterRepub?.questions?.length}`);

// ================================================================ D. book file metadata + guards
const nasty = (await makeBook(admin, 'hidden', '../../../etc/' + String.fromCharCode(0x202e) + 'pass' + String.fromCharCode(1) + 'wd.pdf')).upload;
check('malicious book filename sanitised (no path, control, bidi)', nasty.originalFileName && !/[\u0000-\u001f‪-‮/\\]/.test(nasty.originalFileName) && !nasty.originalFileName.includes('..'), JSON.stringify(nasty.originalFileName));
const longName = (await makeBook(admin, 'hidden', `${'ก'.repeat(400)}.pdf`)).upload;
check('very long filename truncated to <=200', (longName.originalFileName || '').length <= 200, `len=${(longName.originalFileName || '').length}`);
check('book upload returns fileSize number', typeof nasty.fileSize === 'number' && nasty.fileSize > 0, `${nasty.fileSize}`);
const bInUse = await makeBook();
await req(`/api/admin/books/${bInUse.id}/courses`, { method: 'PUT', cookie: admin, body: { courseIds: [cC] } });
const delUsed = await req(`/api/admin/books/${bInUse.id}`, { method: 'DELETE', cookie: admin });
check('delete a bound book -> 409 BOOK_IN_USE', delUsed.status === 409 && errCode(delUsed) === 'BOOK_IN_USE', `${delUsed.status} ${errCode(delUsed)}`);
const patchPdf = await req(`/api/admin/books/${bInUse.id}`, { method: 'PATCH', cookie: admin, body: { pdfPath: 'x.pdf' } });
check('PATCH book pdfPath -> 400 FIELD_SERVER_ONLY', patchPdf.status === 400 && errCode(patchPdf) === 'FIELD_SERVER_ONLY', `${patchPdf.status} ${errCode(patchPdf)}`);
const draftNoPdf = (await req('/api/admin/books', { method: 'POST', cookie: admin, body: { title: 'QA-R6 nopdf', author: 'x', visibility: 'hidden' } })).data?.book?.id;
const pubNoPdf = await req(`/api/admin/books/${draftNoPdf}/publish`, { method: 'POST', cookie: admin });
check('publish without a PDF -> 409 PDF_REQUIRED', pubNoPdf.status === 409 && errCode(pubNoPdf) === 'PDF_REQUIRED', `${pubNoPdf.status} ${errCode(pubNoPdf)}`);
const detail = await req(`/api/admin/books/${bInUse.id}`, { cookie: admin });
check('admin book detail never exposes a storage path', !/pdfPath|storage|private:|[0-9a-f-]{36}\.pdf/.test(detail.text), (detail.text.match(/pdfPath|storage|[0-9a-f-]{36}\.pdf/) || ['clean'])[0]);

// ================================================================ E. QR {token, cohortId}
const { id: cQ } = await makeCourse('qr');
const qrA = await makeRound(cQ); const qrB = await makeRound(cQ);
const { id: cOther } = await makeCourse('qro'); const qrForeign = await makeRound(cOther);
const tok = (await req(`/api/enrollments/qr-token`, { method: 'POST', cookie: admin, body: { courseId: cQ } })).data?.token;
const U = await makeLearner('qr');
const noRound = await req('/api/enroll/qr', { method: 'POST', cookie: U.cookie, headers: { origin: ORIGIN }, body: { token: tok } });
check('QR course token without cohortId -> 409 ROUND_REQUIRED + rounds list', noRound.status === 409 && errCode(noRound) === 'ROUND_REQUIRED' && Array.isArray(noRound.data?.rounds), `${noRound.status} ${errCode(noRound)} rounds=${noRound.data?.rounds?.length}`);
const badRound = await req('/api/enroll/qr', { method: 'POST', cookie: U.cookie, headers: { origin: ORIGIN }, body: { token: tok, cohortId: 'x' } });
check('QR cohortId not a number -> 400 INVALID_ROUND', badRound.status === 400 && errCode(badRound) === 'INVALID_ROUND', `${badRound.status} ${errCode(badRound)}`);
const foreignRound = await req('/api/enroll/qr', { method: 'POST', cookie: U.cookie, headers: { origin: ORIGIN }, body: { token: tok, cohortId: qrForeign } });
check('QR cohortId from another course -> 400 INVALID_ROUND', foreignRound.status === 400 && errCode(foreignRound) === 'INVALID_ROUND', `${foreignRound.status} ${errCode(foreignRound)}`);
const okQr = await Promise.all(Array.from({ length: 4 }, () => req('/api/enroll/qr', { method: 'POST', cookie: U.cookie, headers: { origin: ORIGIN }, body: { token: tok, cohortId: qrA } })));
const seated = (await q("SELECT COUNT(*) n FROM enrollments WHERE user_id=? AND course_id=? AND status IN ('enrolled','in_progress','pending','completed')", [U.id, cQ]))[0].n;
check('QR idempotent: parallel confirms -> one enrolment, all 200', okQr.every((r) => r.status === 200) && seated === 1, `${okQr.map((r) => `${r.status}${r.data?.alreadyEnrolled ? '/again' : ''}`).join(',')} seated=${seated}`);

// ================================================================ F. enrollments scope=all + instructor GET
const instr = await session('demo-instructor');
const all = await req('/api/enrollments?scope=all&pageSize=10', { cookie: admin });
check('scope=all admin: paged, no email keys', all.status === 200 && ![...sensitiveKeys(all.data)].some((k) => /email/i.test(k)), `${all.status} keys=${[...new Set([...sensitiveKeys(all.data)].map((k) => k.replace(/\[\]/g, '')))].slice(0, 5)}`);
for (const qs of ['scope=all&pageSize=1000', 'scope=all&page=0', 'scope=all&status=evil']) {
    const r = await req(`/api/enrollments?${qs}`, { cookie: admin });
    note(`scope=all ?${qs}`, `${r.status} ${errCode(r) || ''} total=${r.data?.total ?? (Array.isArray(r.data) ? r.data.length : '')}`);
}
const instrGet = await req('/api/enrollments?scope=all&pageSize=5', { cookie: instr });
note('instructor GET /api/enrollments scope=all', `${instrGet.status} ${errCode(instrGet) || ''}`);
const instrPost = await req('/api/enrollments', { method: 'POST', cookie: instr, body: { courseId: cQ, cohortId: qrA } });
note('instructor POST /api/enrollments (proxy should allow GET only)', `${instrPost.status} ${errCode(instrPost) || ''}`);

// ================================================================ G. bank/quiz in-use + getQuiz stems
const bankDel = await req('/api/admin/question-bank/banks/1', { method: 'DELETE', cookie: admin });
check('DELETE bank 1 (used by draw rules) -> 409 BANK_IN_USE', bankDel.status === 409 && errCode(bankDel) === 'BANK_IN_USE', `${bankDel.status} ${errCode(bankDel)}`);
const quizDel = await req('/api/admin/question-bank/quizzes/2', { method: 'DELETE', cookie: admin });
check('DELETE quiz 2 (has attempts) -> 409 QUIZ_IN_USE', quizDel.status === 409 && errCode(quizDel) === 'QUIZ_IN_USE', `${quizDel.status} ${errCode(quizDel)}`);
const bankSearch = await req('/api/admin/question-bank/banks?q=%25%25&page=1&pageSize=5', { cookie: admin });
check('bank search q=%% literal, paged', bankSearch.status === 200 && (bankSearch.data?.banks || []).length === 0, `${bankSearch.status} n=${(bankSearch.data?.banks || []).length}`);
const demoLearner = await session('demo-learner');
const quizLearner = await req('/api/quizzes?id=1', { cookie: demoLearner });
check('learner getQuiz has stems but no answer keys', quizLearner.status === 200 && !/correctAnswers|"answer"|answerKey|"correct"/.test(quizLearner.text), `${quizLearner.status} ${(quizLearner.text.match(/correctAnswers|answerKey|"correct"/) || ['clean'])[0]}`);

// ================================================================ H. r5 fixes
const qBody = { title: 'QA-R6 แบบสอบถาม', enabled: true, requiredForCertificate: false, sections: [{ title: 'ส', questions: [{ type: 'TEXT', text: 'x', required: false }] }] };
const aq = (await req('/api/admin/questionnaires', { method: 'POST', cookie: admin, body: qBody })).data;
const aqId = aq?.questionnaire?.id ?? aq?.id;
const { id: cQn } = await makeCourse('qn', { instructorIds: [36, instrOwn.id] });
await req(`/api/admin/courses/${cQn}/questionnaire`, { method: 'PUT', cookie: admin, body: { questionnaireId: aqId } });
const resOwn = await req(`/api/admin/questionnaires/${aqId}/results`, { cookie: instrOwn.cookie });
const resOther = await req(`/api/admin/questionnaires/${aqId}/results`, { cookie: instrOther.cookie });
const res1Other = await req('/api/admin/questionnaires/1/results', { cookie: instrOther.cookie });
const delOwn = await req(`/api/admin/questionnaires/${aqId}`, { method: 'DELETE', cookie: instrOwn.cookie });
check('R5-1 fixed: unrelated instructor cannot read questionnaire results', [403, 404].includes(resOther.status) && [403, 404].includes(res1Other.status), `assigned=${resOwn.status} other=${resOther.status} seeded1=${res1Other.status}`);
check('R5-2 fixed: assigned instructor cannot delete an admin questionnaire', [403, 404].includes(delOwn.status), `${delOwn.status} ${errCode(delOwn)}`);
const resCourse = await req(`/api/admin/questionnaires/${aqId}/results?courseId=53`, { cookie: instrOwn.cookie });
check('assigned instructor cannot pull results for a course they do not teach', [403, 404].includes(resCourse.status), `${resCourse.status}`);
for (const qs of ['limit=100000', 'page=0', 'from=2026-13-01']) {
    const r = await req(`/api/admin/audit?${qs}`, { cookie: admin });
    check(`audit ?${qs} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const mcpUser = `qa-r6-pw-${uniq()}`;
await req('/api/users', { method: 'POST', cookie: admin, body: { username: mcpUser, email: `${mcpUser}@example.test`, password: QA_PASSWORD } });
createdUsers.push(`${mcpUser}`);
const mc = (await login(mcpUser, QA_PASSWORD)).cookie;
const unchanged = await req('/api/me/password', { method: 'POST', cookie: mc, body: { currentPassword: QA_PASSWORD, newPassword: QA_PASSWORD } });
check('PASSWORD_UNCHANGED on reuse', unchanged.status === 400 && errCode(unchanged) === 'PASSWORD_UNCHANGED', `${unchanged.status} ${errCode(unchanged)}`);
const roleEvil = await req('/api/users?role=evil', { cookie: admin });
check('GET /api/users?role=evil -> 400', roleEvil.status === 400, `${roleEvil.status} ${errCode(roleEvil)}`);

console.log(`\nCreated: courses ${cC},${cS},${cQ},${cOther},${cQn} packages ${pkgC},${bpkg},${spkg} books ${bookC},${bInUse.id} questionnaire ${aqId} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
