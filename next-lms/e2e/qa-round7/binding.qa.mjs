#!/usr/bin/env node
/*
 * QA round 7 — section ↔ lesson package / book binding, package completion projection,
 * book access after unbind, cover delete races, M3 matching ids, M5 content-first,
 * P7-BUG-003/004, login back-off collation, follow-ups. Live against QA_BASE (:3005).
 * Run from next-lms/: node e2e/qa-round7/binding.qa.mjs
 */
import {
    req, session, login, errCode, one, sql, randIp, rec, in_, saveResults, cleanup, mkUser, mkCourse, mkRound, mkSection,
    enrol, admin, mkPackage, mkBook, bookUpload, PNG, QA_PW, RUN7, TAG7,
} from './lib.mjs';

const G = (g) => (id, what, r, pass, note) => rec(g, id, what, r, pass, note);
const S = '/api/courses/sections';
const QB = '/api/admin/question-bank';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const put = (cookie, body) => req(S, { method: 'PUT', cookie, body });
const secRow = (id) => one('SELECT lesson_package_id p, book_id b, section_type t FROM sections WHERE id=?', [id]);
const audit = async (a, sinceMs, pred) => {
    const r = await req('/api/admin/audit?pageSize=100', { cookie: a });
    return (r.data?.items || []).filter((e) => new Date(e.createdAt).getTime() >= sinceMs - 3000 && pred(e));
};
const beacon = (cookie, sectionId, body) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body });

async function main() {
    const a = await admin();
    const iA = await mkUser('INSTRUCTOR', 'ia');
    const iB = await mkUser('INSTRUCTOR', 'ib');
    const l1 = await mkUser('LEARNER', 'l');
    const l2 = await mkUser('LEARNER', 'l');
    const l3 = await mkUser('LEARNER', 'l');

    const cA = await mkCourse({ cookie: iA.cookie, instructorIds: [iA.id] });
    const rA = await mkRound(cA.id, { cookie: iA.cookie });
    const cB = await mkCourse({ cookie: iB.cookie, instructorIds: [iB.id] });
    const s1 = await mkSection(cA.id, { cookie: iA.cookie });
    const s2 = await mkSection(cA.id, { cookie: iA.cookie });
    const s3 = await mkSection(cA.id, { cookie: iA.cookie });
    const sQuiz = await mkSection(cA.id, { cookie: iA.cookie, sectionType: 'quiz' });
    const sB = await mkSection(cB.id, { cookie: iB.cookie });
    const pA = await mkPackage(cA.id, { cookie: iA.cookie });
    const pA2 = await mkPackage(cA.id, { cookie: iA.cookie });
    const pDraft = await mkPackage(cA.id, { cookie: iA.cookie, publish: false });
    const pB = await mkPackage(cB.id, { cookie: iB.cookie });
    const pAdmOnA = await mkPackage(cA.id, { cookie: a });
    const bA = await mkBook({ cookie: iA.cookie, visibility: 'course_only' });
    const bDraft = await mkBook({ cookie: iA.cookie, publish: false });
    const bB = await mkBook({ cookie: iB.cookie });

    // ------------------------------------------------------------ binding authorization / validation
    {
        const t = G('bind');
        const since = Date.now();
        let r = await put(iA.cookie, { id: s1.id, name: 'bound', lessonPackageId: pA.id });
        let row = await secRow(s1.id);
        t('own-published', 'instructor A binds own published package to own section', r, r.status === 200 && Number(row.p) === pA.id, `db=${row.p}`);
        const au = await audit(a, since, (e) => Number(e.entityId) === s1.id && /SECTION/i.test(e.entity || ''));
        t('audit', 'audit entry with lessonPackageId and previous value', { status: au.length }, au.some((e) => JSON.stringify(e).includes(`"lessonPackageId":${pA.id}`)), JSON.stringify(au[0]?.details || au[0] || {}).slice(0, 200));
        r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: pDraft.id });
        t('draft', 'bind a draft package', r, r.status === 409 && errCode(r) === 'PACKAGE_NOT_PUBLISHED');
        r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: pB.id });
        t('other-owner', 'instructor A binds instructor B\'s package (other course)', r, r.status === 403 && errCode(r) === 'LESSON_PACKAGE_FORBIDDEN');
        r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: pAdmOnA.id });
        t('admin-pkg-on-own-course', 'instructor A binds an admin-owned package that is on A\'s course', r, r.status === 403, `code ${errCode(r)} (instructor cannot reuse an admin-authored package)`);
        r = await put(iB.cookie, { id: s2.id, name: 'x', lessonPackageId: pB.id });
        t('other-course', 'instructor B binds into A\'s section', r, r.status === 403 && errCode(r) === 'COURSE_FORBIDDEN');
        r = await put(a, { id: s2.id, name: 'x', lessonPackageId: pB.id });
        t('cross-course-admin', 'admin binds course-B package into course-A section', r, r.status === 400 && errCode(r) === 'INVALID_COURSE');
        r = await put(l1.cookie, { id: s2.id, name: 'x', lessonPackageId: pA.id });
        t('learner', 'learner PUT bind', r, r.status === 403);
        r = await req(S, { method: 'PUT', body: { id: s2.id, name: 'x', lessonPackageId: pA.id } });
        t('anon', 'anonymous PUT bind', r, r.status === 401);
        for (const v of ['5', 0, -1, 1.5, 1e20, true, {}, [pA.id], 'abc', Number.MAX_SAFE_INTEGER + 2]) {
            r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: v });
            t(`pkg-${JSON.stringify(v)}`, `lessonPackageId=${JSON.stringify(v)}`, r, r.status === 400 && errCode(r) === 'INVALID_ID', `code ${errCode(r)}`);
        }
        r = await put(iA.cookie, { id: s2.id, name: 'x', lessonPackageId: 999999999 });
        t('pkg-999999999', 'lessonPackageId=999999999', r, r.status === 404, `code ${errCode(r)}`);
        r = await put(iA.cookie, { id: sQuiz.id, name: 'q', lessonPackageId: pA.id });
        t('quiz-section', 'bind package to a quiz section', r, r.status === 400 && errCode(r) === 'INVALID_SECTION');
        r = await put(iA.cookie, { id: s1.id, name: 'bound', sectionType: 'quiz' });
        t('to-quiz', 'change a bound section to quiz', r, r.status === 400 && errCode(r) === 'INVALID_SECTION');
        r = await put(iA.cookie, { id: s1.id, name: 'bound', sectionType: 'quiz', lessonPackageId: null });
        t('to-quiz-with-unbind', 'change to quiz while unbinding in the same request', r, r.status === 200, `code ${errCode(r)}`);
        await put(iA.cookie, { id: s1.id, name: 'bound', sectionType: 'lesson', lessonPackageId: pA.id });
        r = await req(S, { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: 'new bound', lessonPackageId: pA2.id } });
        const newId = r.data?.section?.id;
        t('post-bound', 'POST new section bound to a package', r, r.status === 200 && Number(r.data?.section?.lessonPackageId ?? (await secRow(newId))?.p) === pA2.id, `id ${newId}`);
        r = await req(S, { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: 'bad', lessonPackageId: pB.id } });
        t('post-other', 'POST section bound to another owner\'s package', r, r.status === 403);
        const cnt = await one("SELECT COUNT(*) n FROM sections WHERE course_id=? AND title='bad'", [cA.id]);
        t('post-other-no-row', 'refused POST left no section row (transaction)', { status: cnt.n }, cnt.n === 0);
        r = await req(S, { method: 'POST', cookie: iA.cookie, body: { courseId: cA.id, name: 'quiz bound', sectionType: 'quiz', bookId: bA.id } });
        t('post-quiz-book', 'POST quiz section with bookId', r, r.status === 400);
        if (newId) await req(`${S}?id=${newId}`, { method: 'DELETE', cookie: iA.cookie });

        // books
        r = await put(iA.cookie, { id: s2.id, name: 'book', bookId: bA.id });
        row = await secRow(s2.id);
        t('book-own', 'instructor A binds own published book', r, r.status === 200 && Number(row.b) === bA.id);
        r = await put(iA.cookie, { id: s3.id, name: 'x', bookId: bB.id });
        t('book-other', 'instructor A binds instructor B\'s book', r, r.status === 403 && errCode(r) === 'BOOK_FORBIDDEN');
        r = await put(iA.cookie, { id: s3.id, name: 'x', bookId: bDraft.id });
        t('book-draft', 'bind a draft book', r, r.status === 409 && errCode(r) === 'BOOK_NOT_PUBLISHED');
        r = await put(iA.cookie, { id: s3.id, name: 'x', bookId: 999999999 });
        t('book-999999999', 'bookId=999999999', r, r.status === 404);
        r = await put(iA.cookie, { id: s3.id, name: 'x', bookId: '7' });
        t('book-string', 'bookId="7"', r, r.status === 400);
        r = await req(`/api/admin/books/${bA.id}`, { method: 'DELETE', cookie: iA.cookie });
        t('book-delete-bound', 'DELETE a book bound only through a section', r, r.status === 409 && errCode(r) === 'BOOK_IN_USE');
        r = await req(`/api/admin/lesson-packages/${pA.id}`, { method: 'DELETE', cookie: iA.cookie });
        t('pkg-delete-bound', 'DELETE a bound package', r, r.status === 409 && errCode(r) === 'PACKAGE_IN_USE');
        r = await req(`/api/admin/books/${bA.id}/hide`, { method: 'POST', cookie: iA.cookie, body: {} });
        t('book-hide-bound', 'hide a bound book (info)', r, true, `status ${r.status} code ${errCode(r)}`);
        if (r.status === 200) { const un = await req(`/api/admin/books/${bA.id}`, { method: 'PATCH', cookie: iA.cookie, body: { visibility: 'course_only' } }); t('book-unhide', 'PATCH visibility back to course_only', un, un.status === 200, `code ${errCode(un)}`); }
        r = await req(`/api/admin/lesson-packages/${pA.id}/unpublish`, { method: 'POST', cookie: iA.cookie, body: {} });
        t('pkg-unpublish-bound', 'unpublish a bound package (info: learners then hit 404 on a required section?)', r, true, `status ${r.status} code ${errCode(r)}`);
        if (r.status === 200) await req(`/api/admin/lesson-packages/${pA.id}/publish`, { method: 'POST', cookie: iA.cookie, body: {} });
    }

    // ------------------------------------------------------------ book access through section binding
    {
        const t = G('book-access');
        const bk = await one('SELECT status, visibility FROM books WHERE id=?', [bA.id]);
        let r = await req(`/api/books/${bA.id}`, { cookie: l1.cookie });
        t('not-enrolled', 'learner not enrolled GET course_only book bound via section', r, in_(r.status, [403, 404]), `book ${JSON.stringify(bk)}`);
        const e = await enrol(l1.cookie, cA.id, rA.id);
        t('enrol', 'learner enrols in course A', e, e.status === 200, `code ${errCode(e)}`);
        r = await req(`/api/books/${bA.id}`, { cookie: l1.cookie });
        t('enrolled', 'enrolled learner GET the section-bound book', r, r.status === 200);
        const f = await req(`/api/books/${bA.id}/file`, { cookie: l1.cookie, headers: { range: 'bytes=0-4' } });
        t('file', 'enrolled learner GET book file', f, in_(f.status, [200, 206]) && f.text.startsWith('%PDF'));
        await put(iA.cookie, { id: s2.id, name: 'book', bookId: null });
        r = await req(`/api/books/${bA.id}`, { cookie: l1.cookie });
        t('after-unbind', 'after unbind the learner loses the course_only book', r, in_(r.status, [403, 404]));
        const f2 = await req(`/api/books/${bA.id}/file`, { cookie: l1.cookie, headers: { range: 'bytes=0-4' } });
        t('file-after-unbind', 'book file after unbind', f2, in_(f2.status, [403, 404]));
        await put(iA.cookie, { id: s2.id, name: 'book', bookId: bA.id, status: 'inactive' });
        r = await req(`/api/books/${bA.id}`, { cookie: l1.cookie });
        t('inactive-section', 'bound but section inactive', r, in_(r.status, [403, 404]));
        await put(iA.cookie, { id: s2.id, name: 'book', status: 'active' });
        r = await req(`/api/books/${bA.id}`, { cookie: iB.cookie });
        t('other-instructor', 'instructor B GET learner book route', r, in_(r.status, [403, 404]), `status ${r.status}`);
        r = await req('/api/books', { cookie: l1.cookie });
        t('shelf', 'learner shelf lists the section-bound book', r, r.status === 200 && r.text.includes(`"id":${bA.id}`), '');
    }

    // ------------------------------------------------------------ cover delete race
    {
        const t = G('cover');
        const up = await bookUpload(iA.cookie, bA.id, PNG, 'cover', 'image/png');
        t('upload', 'upload cover PNG', up, up.status === 200, `code ${errCode(up)} ${up.text.slice(0, 80)}`);
        const since = Date.now();
        const ds = await Promise.all([1, 2, 3].map(() => req(`/api/admin/books/${bA.id}/cover`, { method: 'DELETE', cookie: iA.cookie })));
        const st = ds.map((r) => r.status);
        t('triple-delete', '3 parallel DELETE cover', { status: st.join(',') }, st.filter((s) => s === 204).length === 1 && ds.every((r) => in_(r.status, [204, 404, 409])), ds.map((r) => errCode(r) || r.status).join(','));
        const au = await audit(a, since, (e) => Number(e.entityId) === bA.id && /DELETE_COVER/.test(e.action || ''));
        t('one-audit', 'exactly one DELETE_COVER audit entry', { status: au.length }, au.length === 1);
        let r = await req(`/api/admin/books/${bA.id}/cover`, { method: 'DELETE', cookie: iA.cookie });
        t('again', 'DELETE cover when none', r, r.status === 404 && errCode(r) === 'COVER_NOT_FOUND');
        r = await req(`/api/admin/books/${bA.id}/cover`, { method: 'DELETE', cookie: iB.cookie });
        t('other', 'instructor B DELETE A\'s cover', r, r.status === 403);
        for (const v of ['abc', '0', '-1', '1.5', '99999999999999999999', '999999999']) {
            r = await req(`/api/admin/books/${v}/cover`, { method: 'DELETE', cookie: a });
            t(`id-${v}`, `DELETE /api/admin/books/${v}/cover`, r, r.status === 404, `code ${errCode(r)}`);
        }
    }

    // ------------------------------------------------------------ published package GET
    {
        const t = G('pkg-get');
        let r = await req(`/api/admin/lesson-packages/${pA.id}?version=published`, { cookie: iA.cookie });
        t('published', 'GET ?version=published', r, r.status === 200 && Array.isArray((r.data.package ?? r.data).pages), '');
        r = await req(`/api/admin/lesson-packages/${pDraft.id}?version=published`, { cookie: iA.cookie });
        t('draft-published', 'GET draft ?version=published', r, r.status === 404 && errCode(r) === 'LESSON_PACKAGE_NOT_PUBLISHED');
        r = await req(`/api/admin/lesson-packages/${pA.id}?version=bogus`, { cookie: iA.cookie });
        t('bad-version', 'GET ?version=bogus', r, r.status === 400);
        r = await req(`/api/admin/lesson-packages/${pB.id}`, { cookie: iA.cookie });
        t('other', 'instructor A GET B\'s package', r, r.status === 403);
        for (const v of ['abc', '0', '-1', '1e3', '999999999']) {
            r = await req(`/api/admin/lesson-packages/${v}`, { cookie: a });
            t(`id-${v}`, `GET package ${v}`, r, r.status === 404, `code ${errCode(r)}`);
        }
        r = await req(`/api/admin/lesson-packages/${pA.id}`, { cookie: iA.cookie });
        t('usage', 'draft GET shows usage of section binding', r, r.status === 200 && JSON.stringify(r.data).includes(`"sectionId":${s1.id}`));
    }

    // ------------------------------------------------------------ concurrency: 5 parallel bind/unbind
    {
        const t = G('race');
        const bodies = [pA.id, null, pA.id, null, pA.id].map((v) => ({ id: s3.id, name: 'race', lessonPackageId: v }));
        const rs = await Promise.all(bodies.map((b) => put(iA.cookie, b)));
        const row = await secRow(s3.id);
        t('5-parallel', '5 parallel bind/unbind on one section', { status: rs.map((r) => r.status).join(',') }, rs.every((r) => in_(r.status, [200, 409])) && (row.p === null || Number(row.p) === pA.id), `final=${row.p} codes=${rs.map((r) => errCode(r) || r.status).join(',')}`);
        const rs2 = await Promise.all([s1.id, s2.id, s3.id].map((id) => put(iA.cookie, { id, name: 'race2', lessonPackageId: pA2.id })));
        t('3-sections-parallel', '3 parallel binds of one package to 3 sections', { status: rs2.map((r) => r.status).join(',') }, rs2.every((r) => in_(r.status, [200, 409])), rs2.map((r) => errCode(r) || r.status).join(','));
        // restore: s1 -> pA, s2 -> book, s3 -> unbound
        await put(iA.cookie, { id: s1.id, name: 'pkg', lessonPackageId: pA.id });
        await put(iA.cookie, { id: s2.id, name: 'book', lessonPackageId: null, bookId: bA.id });
        await put(iA.cookie, { id: s3.id, name: 'plain', lessonPackageId: null });
    }

    // ------------------------------------------------------------ completion projection
    {
        const t = G('complete');
        const ans = (cookie, p) => req(`/api/lesson-packages/${p.id}/answer`, { method: 'POST', cookie, body: { pageId: p.quizPageId, answer: ['ข'] } });
        // l1 is enrolled. s1 bound to pA. Also bind pA to s3 to see double projection.
        await put(iA.cookie, { id: s3.id, name: 'dup pkg', lessonPackageId: pA.id });
        let r = await ans(l1.cookie, pA);
        t('answer', 'learner answers the only question correctly', r, r.status === 200 && r.data?.completed === true, `code ${errCode(r)} course=${JSON.stringify(r.data?.course || null).slice(0, 120)}`);
        const enr = await one('SELECT id, status, progress_percent pp FROM enrollments WHERE user_id=? AND course_id=?', [l1.id, cA.id]);
        const lp = await sql('SELECT section_id s, status FROM learning_progress WHERE enrollment_id=?', [enr.id]);
        const done = lp.filter((x) => x.status === 'completed').map((x) => Number(x.s));
        t('projected', 'bound section s1 completed in learning_progress', { status: done.join(',') }, done.includes(s1.id), `rows ${JSON.stringify(lp)}`);
        t('double-bind', 'one package bound to 2 sections completes both (info: 2 of N sections from one package)', { status: done.length }, true, `completed sections=${done.join(',')} enrolment ${enr.status} ${enr.pp}%`);
        r = await ans(l1.cookie, pA);
        const lp2 = await sql('SELECT COUNT(*) n FROM learning_progress WHERE enrollment_id=?', [enr.id]);
        t('re-answer', 'answering again does not duplicate progress rows', r, r.status === 200 && Number(lp2[0].n) === lp.length, `rows ${lp2[0].n}`);
        // late binding: l2 enrols, completes pA2 while it is unbound, then the package gets bound
        await enrol(l2.cookie, cA.id, rA.id);
        r = await ans(l2.cookie, pA2);
        t('late-complete-unbound', 'learner 2 completes package pA2 while it is unbound', r, r.status === 200 && r.data?.completed === true);
        await put(iA.cookie, { id: s3.id, name: 'late', lessonPackageId: pA2.id });
        const enr2 = await one('SELECT id FROM enrollments WHERE user_id=? AND course_id=?', [l2.id, cA.id]);
        const late = await one('SELECT status FROM learning_progress WHERE enrollment_id=? AND section_id=?', [enr2.id, s3.id]);
        t('late-bind-projection', 'binding a package the learner already completed marks the section complete', { status: late?.status || 'none' }, late?.status === 'completed', 'completion is projected only at the moment the package is completed');
        const prog = await req(`/api/learning/sections/${s3.id}/progress`, { method: 'POST', cookie: l2.cookie, body: { watchedDelta: 0 } });
        t('late-bind-beacon', 'section beacon on the late-bound section (info)', prog, true, `status ${prog.status} ${prog.text.slice(0, 120)}`);
        // not enrolled learner
        r = await ans(l3.cookie, pA);
        t('not-enrolled-answer', 'learner not enrolled answers', r, in_(r.status, [403, 404]), `code ${errCode(r)}`);
    }

    // ------------------------------------------------------------ M3 matching ids, M5 content-first, P7-004 certificate
    const cM = await mkCourse({ extra: { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } });
    const rM = await mkRound(cM.id, { extra: { certificate: 'issue', autoApproveCertificate: true, allowPrint: true } });
    const secDoc = await mkSection(cM.id);
    let bankId; let quizId;
    {
        const t = G('M3-M5');
        const bank = await req(`${QB}/banks`, { method: 'POST', cookie: a, body: { title: `${TAG7} bank`, description: 'qa' } });
        bankId = bank.data?.bank?.id;
        const cat = await req(`${QB}/banks/${bankId}/categories`, { method: 'POST', cookie: a, body: { name: 'หมวด QA7' } });
        const categoryId = cat.data?.category?.id;
        const qm = await req(`${QB}/banks/${bankId}/questions`, { method: 'POST', cookie: a, body: { categoryId, type: 'matching', difficulty: 'easy', stem: `${TAG7} จับคู่`, points: 1,
            options: { left: [{ id: 'l1', text: 'หนึ่ง' }, { id: 'l2', text: 'สอง' }, { id: 'l3', text: 'สาม' }], right: [{ id: 'r1', text: '1' }, { id: 'r2', text: '2' }, { id: 'r3', text: '3' }, { id: 'r4', text: '4' }] },
            answerKey: { pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } } } });
        t('matching-create', 'create matching question', qm, qm.status === 201, `code ${errCode(qm)} ${qm.text.slice(0, 120)}`);
        const qs = await req(`${QB}/banks/${bankId}/questions`, { method: 'POST', cookie: a, body: { categoryId, type: 'single_choice', difficulty: 'easy', stem: `${TAG7} ข้อ`, options: [{ id: 'a', text: 'ถูก' }, { id: 'b', text: 'ผิด' }], answerKey: { correct: ['a'] }, points: 1 } });
        const quiz = await req(`${QB}/quizzes`, { method: 'POST', cookie: a, body: { courseId: cM.id, title: `${TAG7} quiz`, passingScore: 50, maxAttempts: 3, status: 'published', fixedQuestionIds: [qm.data?.question?.id, qs.data?.question?.id].filter(Boolean) } });
        quizId = quiz.data?.quiz?.id;
        t('quiz-create', 'create quiz on cert course', quiz, quiz.status === 201, `code ${errCode(quiz)} ${quiz.text.slice(0, 160)}`);
        const L = await mkUser('LEARNER', 'm5');
        // M5: before enrolment / pending
        let r = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: L.cookie, body: {} });
        t('not-enrolled', 'start attempt not enrolled', r, r.status === 403 && errCode(r) === 'ENROLLMENT_REQUIRED');
        await enrol(L.cookie, cM.id, rM.id);
        r = await req(`/api/quizzes/${quizId}/attempts`, { method: 'POST', cookie: L.cookie, body: {} });
        t('start', 'start attempt enrolled', r, in_(r.status, [200, 201]));
        const at = r.data?.attempt;
        const mq = at?.questions?.find((q) => q.type === 'matching');
        const ids = JSON.stringify(mq?.matching || mq?.options || {});
        t('M3-ids', 'matching right-side ids are opaque (not r1..r4)', { status: r.status }, mq && !/"r[1-4]"/.test(ids), ids.slice(0, 200));
        t('M3-no-key', 'attempt view has no answer key', r, !/answerKey|"pairs"|"correct"/.test(r.text));
        // answer all correctly
        const sq = at?.questions?.find((q) => q.type === 'single_choice');
        const rightByText = Object.fromEntries((mq?.matching?.right || mq?.options?.right || []).map((x) => [x.text, x.id]));
        const pairs = { l1: rightByText['1'], l2: rightByText['2'], l3: rightByText['3'] };
        const answers = [{ questionId: sq?.id, response: { optionId: 'a' } }, { questionId: mq?.id, response: { pairs } }];
        const sv = await req(`/api/quizzes/attempts/${at?.id}/answers`, { method: 'PUT', cookie: L.cookie, body: { answers } });
        t('save', 'save answers', sv, sv.status === 200, `code ${errCode(sv)} ${sv.text.slice(0, 120)}`);
        const sub = await req(`/api/quizzes/attempts/${at?.id}/submit`, { method: 'POST', cookie: L.cookie, body: {} });
        const enrM = await one('SELECT id, status FROM enrollments WHERE user_id=? AND course_id=?', [L.id, cM.id]);
        t('M5-pass-no-complete', 'quiz passed without studying: enrolment NOT completed', sub, sub.status === 200 && sub.data?.attempt?.result?.passed === true && enrM.status !== 'completed',
            `passed=${sub.data?.attempt?.result?.passed} score=${sub.data?.attempt?.result?.score} enrol=${enrM.status} body=${JSON.stringify(sub.data?.certificate || sub.data?.attempt?.certificate || '').slice(0, 120)}`);
        const cert0 = await one('SELECT COUNT(*) n FROM certificates WHERE enrollment_id=?', [enrM.id]);
        t('M5-no-cert', 'no certificate before content done', { status: cert0.n }, cert0.n === 0);
        // study the document section (30 s credited) → course completes, P7-BUG-004 certificate
        const b0 = await beacon(L.cookie, secDoc.id, { watchedDelta: 0 });
        t('beacon-start', 'start section beacon', b0, b0.status === 200, `code ${errCode(b0)}`);
        // P7-BUG-003 in parallel: pending enrolment beacon
        const cP = await mkCourse({ extra: { approval: 'admin' } });
        const rP = await mkRound(cP.id, { approval: 'admin' });
        const secP = await mkSection(cP.id);
        const LP = await mkUser('LEARNER', 'pend');
        const ep = await enrol(LP.cookie, cP.id, rP.id);
        const pend = await beacon(LP.cookie, secP.id, { watchedDelta: 5 });
        G('P7-003')('pending-beacon', 'pending enrolment section beacon', pend, pend.status === 403 && errCode(pend) === 'PENDING_APPROVAL', `enrol ${ep.status} ${ep.data?.enrollment?.status || ep.data?.status || ''}`);
        await sleep(32_500);
        const b1 = await beacon(L.cookie, secDoc.id, { watchedDelta: 32 });
        const enrM2 = await one('SELECT status FROM enrollments WHERE id=?', [enrM.id]);
        const cert = await one('SELECT status FROM certificates WHERE enrollment_id=?', [enrM.id]);
        t('M5-complete-after-study', 'after studying the section the enrolment completes (quiz already passed)', b1, b1.status === 200 && enrM2.status === 'completed', `enrol=${enrM2.status} beacon=${JSON.stringify(b1.data?.course || {}).slice(0, 160)}`);
        G('P7-004')('cert-issued', 'certificate issued for the authored course on completion', { status: cert?.status || 'none' }, cert?.status === 'issued', JSON.stringify(b1.data?.course?.certificate || null));
        // over-claim: beacon claiming 10000 s right after start
        const L2 = await mkUser('LEARNER', 'oc');
        await enrol(L2.cookie, cM.id, rM.id);
        await beacon(L2.cookie, secDoc.id, { watchedDelta: 0 });
        const oc = await beacon(L2.cookie, secDoc.id, { watchedDelta: 10000 });
        const ocRow = await one('SELECT lp.status FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.user_id=? AND lp.section_id=?', [L2.id, secDoc.id]);
        t('beacon-overclaim', 'watchedDelta 10000 right after start does not complete', oc, ocRow?.status !== 'completed', `status ${ocRow?.status}`);
    }

    // ------------------------------------------------------------ login back-off vs collation (M1 follow-up)
    {
        const t = G('M1-collation');
        const v = await mkUser('LEARNER', 'col');
        const generic401 = (r) => r.status === 401 && errCode(r) === 'INVALID_CREDENTIALS' && !r.headers.get('retry-after');
        for (let i = 0; i < 5; i += 1) await req('/api/auth/login', { method: 'POST', ip: '10.77.0.1', body: { username: v.username, password: `bad-${i}` } });
        const locked = await req('/api/auth/login', { method: 'POST', ip: '10.77.0.1', body: { username: v.username, password: QA_PW } });
        t('locked', 'correct password after five failures (same spelling)', locked, generic401(locked), `code ${errCode(locked)}`);
        const variant = v.username.replace('qa-', 'qá-');
        const byVariant = await req('/api/auth/login', { method: 'POST', ip: '10.77.0.1', body: { username: variant, password: QA_PW } });
        t('accent-variant-bypass', 'accented username while account is locked', byVariant, generic401(byVariant), `code ${errCode(byVariant)}`);
        const upper = await req('/api/auth/login', { method: 'POST', ip: '10.77.0.1', body: { username: v.email, password: QA_PW } });
        t('email-instead', 'same account by email while username is locked', upper, generic401(upper), `code ${errCode(upper)}`);
        const guesses = [];
        for (const ch of ['á', 'à', 'â', 'ä', 'ã', 'å', 'ā']) {
            const name = v.username.replace('qa-', `q${ch}-`);
            for (let i = 0; i < 5; i += 1) guesses.push(await req('/api/auth/login', { method: 'POST', ip: '10.77.0.2', body: { username: name, password: `guess-${ch}-${i}` } }));
        }
        t('variant-guess-budget', '35 wrong guesses across seven accent variants from a fresh IP',
            { status: guesses.map((r) => r.status).join(',') },
            guesses.slice(0, 30).every(generic401) && guesses.slice(30).every((r) =>
                r.status === 429 && errCode(r) === 'RATE_LIMITED' && !!r.headers.get('retry-after')));
    }

    // ------------------------------------------------------------ follow-ups from api-sec
    {
        const t = G('followup');
        const cat = await req('/api/admin/media/categories', { method: 'POST', cookie: a, body: { name: `${TAG7} cat2`, sortOrder: 1 } });
        const cid = cat.data?.id ?? cat.data?.category?.id;
        let r = await req(`/api/admin/media/categories/${cid}`, { method: 'PUT', cookie: a, body: { name: 'x', sortOrder: -1 } });
        t('cat-put-neg', 'PUT media category sortOrder -1', r, r.status === 400, `code ${errCode(r)}`);
        r = await req(`/api/admin/media/categories/${cid}`, { method: 'PUT', cookie: a, body: { name: 'ก'.repeat(61) } });
        t('cat-put-long', 'PUT media category name 61 chars', r, r.status === 400, `code ${errCode(r)}`);
        r = await req(`/api/admin/media/categories/${cid}`, { method: 'PUT', cookie: iA.cookie, body: { name: 'x' } });
        t('cat-put-instructor', 'instructor PUT media category', r, r.status === 403, `code ${errCode(r)}`);
        r = await req('/api/admin/media/categories/reorder', { method: 'POST', cookie: a, body: { ids: ['abc'] } });
        t('cat-reorder-bad', 'reorder ids ["abc"]', r, in_(r.status, [400, 404, 405]) && r.status !== 500, `code ${errCode(r)}`);
        await req(`/api/admin/media/categories/${cid}`, { method: 'DELETE', cookie: a });
        r = await req('/api/admin/media/items/upload', { method: 'POST', cookie: a, raw: Buffer.from('not an mp4 at all'), headers: { 'content-type': 'video/mp4', 'x-media-title': 'qa-r7-bad' } });
        t('upload-not-mp4', 'raw upload non-MP4 bytes (title header)', r, r.status === 400 && !/filePath|\.local-media/.test(r.text), `code ${errCode(r)} ${r.text.slice(0, 100)}`);
        r = await req('/api/admin/media/items/upload', { method: 'POST', cookie: l1.cookie, raw: Buffer.from('x'), headers: { 'content-type': 'video/mp4', 'x-media-title': 'x' } });
        t('upload-learner', 'learner upload MP4', r, r.status === 403);
        r = await req('/api/admin/media/courses', { method: 'POST', cookie: iA.cookie, body: { title: `${TAG7} mc`, coverPath: 'https://evil.example/pixel.gif' } });
        const mcId = r.data?.id ?? r.data?.course?.id;
        t('media-coverPath-external', 'instructor sets media course coverPath to an external URL', r, !in_(r.status, [200, 201]), `status ${r.status} stored=${JSON.stringify(r.data?.coverPath ?? r.data?.course?.coverPath ?? null)}`);
        if (mcId) await req(`/api/admin/media/courses/${mcId}`, { method: 'DELETE', cookie: a });
    }

    console.log('\ncleanup…');
    if (quizId) await req(`${QB}/quizzes/${quizId}`, { method: 'DELETE', cookie: a });
    const left = await cleanup();
    if (bankId) { const d = await req(`${QB}/banks/${bankId}`, { method: 'DELETE', cookie: a }); rec('cleanup', 'bank', 'delete qa bank', d, in_(d.status, [200, 204]), errCode(d)); }
    rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
    saveResults('binding');
}

main().catch(async (e) => { console.error('CRASH', e); try { await cleanup(); } catch (e2) { console.error('cleanup failed', e2.message); } saveResults('binding'); process.exit(1); });
