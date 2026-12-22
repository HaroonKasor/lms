/*
 * Phase 7 — Native lesson packages: authoring, publish snapshot, learner reading/answers/progress
 * (docs/testing/cases/lesson-packages.md). QA-P7 course + package owned by demo-admin.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const AP = '/api/admin/lesson-packages';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const quizPage = () => ({ type: 'quiz', questions: [{ type: 'single', question: 'ข้อ 1', options: ['ก', 'ข'], correctAnswers: ['ข'] }] });

export default {
    name: 'lesson-packages',
    catalogue: 'lesson-packages.md',
    async setup() {
        const admin = await session('demo-admin');
        const c = await fx.openCourse();
        const pk = await req(AP, { method: 'POST', cookie: admin, body: { title: `${fx.TAG} บทเรียน`, courseId: c.courseId } });
        if (![200, 201].includes(pk.status)) throw new Error(`package ${pk.status} ${pk.text.slice(0, 160)}`);
        const id = pk.data.package?.id ?? pk.data.id;
        fx.onCleanup(async (a) => { await req(`${AP}/${id}/unpublish`, { method: 'POST', cookie: a, body: {} }); await req(`${AP}/${id}`, { method: 'DELETE', cookie: a }); });
        const p1 = await req(`${AP}/${id}/pages`, { method: 'POST', cookie: admin, body: { type: 'content', markdown: '# หน้า 1\n\n[x](javascript:alert(1)) <script>alert(1)</script>' } });
        const p2 = await req(`${AP}/${id}/pages`, { method: 'POST', cookie: admin, body: quizPage() });
        if (![200, 201].includes(p1.status) || ![200, 201].includes(p2.status)) throw new Error(`pages ${p1.status}/${p2.status} ${p2.text.slice(0, 160)}`);
        const u = await fx.learner('lp');
        await fx.enrol(u.cookie, c.courseId, c.roundId);
        const other = await fx.instructor('lo');
        const pageId = (p1.data.page ?? p1.data).id; const quizId = (p2.data.page ?? p2.data).id;
        return { admin, c, id, u, other, pageId, quizId, ids: { id, pageId }, ownedMarker: fx.TAG };
    },
    tests: [
        getOk('TC-LPK-0078', AP, 'admin', { check: (r, { s }) => ok(r.text.includes(`"id":${s.id}`), 'QA package listed'), expected: 'HTTP 200 list with `usageCount`, `editedAfterPublish`.' }),
        t('TC-LPK-0081', 'POST /api/admin/lesson-packages creates a draft; a course the instructor does not own is refused', async ({ s }) => {
            eq((await one('SELECT status FROM lesson_packages WHERE id=?', [s.id])).status, 'draft', 'draft');
            st(await req(AP, { method: 'POST', cookie: s.other.cookie, body: { title: 'x', courseId: s.c.courseId } }), 403);
        }, { role: 'Admin', expected: 'Admin create → HTTP 200/201, status `draft`; another instructor on the admin course → HTTP 403.' }),
        t('TC-LPK-0064', 'POST /api/admin/lesson-packages/[id]/pages adds content and quiz pages', async ({ s }) => {
            eq((await one('SELECT COUNT(*) n FROM lesson_pages WHERE package_id=?', [s.id])).n, 2, 'pages');
            st(await req(`${AP}/${s.id}/pages`, { method: 'POST', cookie: s.admin, body: { type: 'quiz', questions: [{ type: 'single', question: 'x', options: ['ก'], correctAnswers: ['ข'] }] } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'Two valid pages stored; a quiz whose correct answer is not an option → HTTP 400.' }),
        getOk('TC-LPK-0017', `${AP}/[id]`, 'admin', { path: ({ s }) => `${AP}/${s.id}`, check: (r) => ok(Array.isArray((r.data.package ?? r.data).pages), 'draft pages'), expected: 'HTTP 200 draft pages with answer keys and `usage`.' }),
        t('TC-LPK-0101', 'GET /api/lesson-packages/[id] of an unpublished package is not readable by a learner', async ({ s }) => {
            st(await req(`/api/lesson-packages/${s.id}`, { cookie: s.u.cookie }), [403, 404]);
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 403/404 while the package is a draft.' }),
        t('TC-LPK-0043', 'POST /api/admin/lesson-packages/[id]/publish publishes a valid package (version +1)', async ({ s }) => {
            const r = await req(`${AP}/${s.id}/publish`, { method: 'POST', cookie: s.admin, body: {} });
            st(r, 200); ok(r.data.checklist?.valid !== false, 'checklist valid');
            const row = await one('SELECT status, version FROM lesson_packages WHERE id=?', [s.id]);
            eq(row.status, 'published', 'status'); ok(row.version >= 1, 'version');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{package, checklist:{valid:true}}`; status `published`, version incremented.' }),
        t('TC-LPK-0001', 'GET /api/lesson-packages/[id] returns published pages without answer keys and with sanitised Markdown', async ({ s }) => {
            const r = await req(`/api/lesson-packages/${s.id}`, { cookie: s.u.cookie });
            st(r, 200);
            ok(!/correctAnswers|"correct"/.test(r.text), 'answer key leaked');
            ok(!/javascript:|<script/i.test(r.text), 'unsafe markdown survived');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 200 pages; no `correctAnswers`; `javascript:` links become `#` and `<script>` is removed.' }),
        t('TC-LPK-0102', 'GET /api/lesson-packages/[id] refuses a learner who is not enrolled', async ({ s }) => {
            const v = await fx.learner('ln');
            st(await req(`/api/lesson-packages/${s.id}`, { cookie: v.cookie }), 403);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403.' }),
        t('TC-LPK-0012', 'POST /api/lesson-packages/[id]/answer grades server-side and keeps the first answer for the score', async ({ s }) => {
            const g = await req(`/api/lesson-packages/${s.id}`, { cookie: s.u.cookie });
            const pages = (g.data.package ?? g.data).pages; const quiz = pages.find((p) => p.type === 'quiz'); const qid = quiz.questions[0].id;
            const wrong = await req(`/api/lesson-packages/${s.id}/answer`, { method: 'POST', cookie: s.u.cookie, body: { pageId: quiz.id, answers: { [qid]: ['ก'] } } });
            st(wrong, 200); eq(wrong.data.correct, false, 'wrong');
            const right = await req(`/api/lesson-packages/${s.id}/answer`, { method: 'POST', cookie: s.u.cookie, body: { pageId: quiz.id, answers: { [qid]: ['ข'] } } });
            st(right, 200); eq(right.data.correct, true, 'right');
            eq(right.data.score, 0, 'score keeps the first (wrong) answer');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200 `{correct:false}` then `{correct:true}`; `score` stays 0 (first answer counts).' }),
        t('TC-LPK-0004', 'PUT /api/lesson-packages/[id]/progress ignores a client "completed" flag', async ({ s }) => {
            const r = await req(`/api/lesson-packages/${s.id}/progress`, { method: 'PUT', cookie: s.u.cookie, body: { currentPage: 1, completed: true } });
            st(r, 200);
            const row = await one('SELECT completed c FROM lesson_progress WHERE user_id=? AND package_id=?', [s.u.id, s.id]);
            ok(!row?.c, 'package completed by a client flag');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 200; lesson_progress.completed stays false (completion is server-derived: 10 s per content page).' }),
        t('TC-LPK-0103', 'PUT /api/lesson-packages/[id]/progress rejects an unknown field', async ({ s }) => {
            st(await req(`/api/lesson-packages/${s.id}/progress`, { method: 'PUT', cookie: s.u.cookie, body: { currentPage: 1, score: 100 } }), 400);
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 (strict body).' }),
        t('TC-LPK-0071', 'POST /api/admin/lesson-packages/[id]/images stores a PNG and rejects a fake image', async ({ s }) => {
            const fd = new FormData(); fd.append('image', new Blob([PNG], { type: 'image/png' }), 'a.png');
            const r = await req(`${AP}/${s.id}/images`, { method: 'POST', cookie: s.admin, form: fd });
            st(r, [200, 201]); s.imageRef = r.data.imageRef ?? r.data.ref ?? r.data.image ?? r.data.name ?? r.data.file;
            const bad = new FormData(); bad.append('image', new Blob([Buffer.from('<svg onload=alert(1)>')], { type: 'image/png' }), 'x.png');
            st(await req(`${AP}/${s.id}/images`, { method: 'POST', cookie: s.admin, form: bad }), 400);
        }, { role: 'Admin', type: 'security', expected: 'A real PNG → HTTP 200 with an image ref; SVG bytes labelled image/png → HTTP 400 (magic check).' }),
        t('TC-LPK-0009', 'GET /api/lesson-packages/[id]/images/[image] rejects a non-UUID image ref', async ({ s }) => {
            st(await req(`/api/lesson-packages/${s.id}/images/..%2F..%2F.env.local`, { cookie: s.u.cookie }), [400, 404]);
        }, { role: 'Learner', type: 'security', expected: 'HTTP 400/404 for a non-UUID or traversal ref; no file outside the package store.' }),
        t('TC-LPK-0022', 'PATCH /api/admin/lesson-packages/[id] on a published package marks editedAfterPublish', async ({ s }) => {
            st(await req(`${AP}/${s.id}`, { method: 'PATCH', cookie: s.admin, body: { title: `${fx.TAG} บทเรียน 2` } }), 200);
            const r = await req(`${AP}/${s.id}`, { cookie: s.admin });
            eq((r.data.package ?? r.data).editedAfterPublish, true, 'editedAfterPublish');
            const learner = await req(`/api/lesson-packages/${s.id}`, { cookie: s.u.cookie });
            ok(!learner.text.includes(`${fx.TAG} บทเรียน 2`), 'draft edit leaked to learners before republish');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; `editedAfterPublish:true`; learners still see the published snapshot title.' }),
        t('TC-LPK-0050', 'PATCH /api/admin/lesson-packages/[id]/pages/[pageId] edits the content page', async ({ s }) => {
            st(await req(`${AP}/${s.id}/pages/${s.pageId}`, { method: 'PATCH', cookie: s.admin, body: { type: 'content', markdown: '# หน้า 1 แก้' } }), 200);
            st(await req(`${AP}/${s.id}/pages/${s.pageId}`, { method: 'PATCH', cookie: s.admin, body: { markdown: 'x' } }), 400, 'INVALID_PAGE_TYPE');
        }, { role: 'Admin', expected: 'Full page body `{type:"content", markdown}` → HTTP 200; without `type` → HTTP 400 `INVALID_PAGE_TYPE`.' }),
        t('TC-LPK-0036', 'POST /api/admin/lesson-packages/[id]/reorder reorders pages; a partial list is refused', async ({ s }) => {
            st(await req(`${AP}/${s.id}/reorder`, { method: 'POST', cookie: s.admin, body: { pageIds: [s.quizId, s.pageId] } }), 200);
            st(await req(`${AP}/${s.id}/reorder`, { method: 'POST', cookie: s.admin, body: { pageIds: [s.pageId] } }), 400);
        }, { role: 'Admin', expected: 'All page ids → HTTP 200; a partial list → HTTP 400.' }),
        t('TC-LPK-0104', 'PUT /api/courses/sections can bind a lesson package to a course section', async ({ s }) => {
            const sec = await fx.section(s.c.courseId);
            await req('/api/courses/sections', { method: 'PUT', cookie: s.admin, body: { id: sec.id, courseId: s.c.courseId, name: 'package section', lessonPackageId: s.id } });
            eq((await one('SELECT lesson_package_id p FROM sections WHERE id=?', [sec.id])).p, s.id, 'sections.lesson_package_id');
        }, { role: 'Admin', type: 'positive', bug: 'P7-BUG-009', expected: 'An authoring API stores `sections.lesson_package_id`, so package completion can count toward the course.' }),
        t('TC-LPK-0057', 'DELETE /api/admin/lesson-packages/[id]/pages/[pageId] removes a page', async ({ s }) => {
            const p = await req(`${AP}/${s.id}/pages`, { method: 'POST', cookie: s.admin, body: { type: 'content', markdown: 'ชั่วคราว' } });
            const pid = (p.data.page ?? p.data).id;
            st(await req(`${AP}/${s.id}/pages/${pid}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
            ok(!(await one('SELECT id FROM lesson_pages WHERE id=?', [pid])), 'row gone');
        }, { role: 'Admin', expected: 'HTTP 200/204; the page row is gone.' }),
        t('TC-LPK-0029', 'DELETE /api/admin/lesson-packages/[id] refuses a published package; unpublish then delete works', async ({ s }) => {
            st(await req(`${AP}/${s.id}`, { method: 'DELETE', cookie: s.admin }), 409, 'PACKAGE_PUBLISHED');
            const p = await req(AP, { method: 'POST', cookie: s.admin, body: { title: `${fx.TAG} draft`, courseId: s.c.courseId } });
            const id = p.data.package?.id ?? p.data.id;
            st(await req(`${AP}/${id}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
        }, { role: 'Admin', type: 'state transition', expected: 'Published → HTTP 409 `PACKAGE_PUBLISHED`; an unbound draft → HTTP 200 deleted.' }),

        idor('TC-LPK-0020', 'GET', `${AP}/[id]`),
        idor('TC-LPK-0026', 'PATCH', `${AP}/[id]`, { body: { title: 'hijack' } }),
        idor('TC-LPK-0033', 'DELETE', `${AP}/[id]`),
        idor('TC-LPK-0040', 'POST', `${AP}/[id]/reorder`, { body: { pageIds: [] } }),
        idor('TC-LPK-0047', 'POST', `${AP}/[id]/publish`),
        idor('TC-LPK-0054', 'PATCH', `${AP}/[id]/pages/[pageId]`, { body: { markdown: 'x' } }),
        idor('TC-LPK-0061', 'DELETE', `${AP}/[id]/pages/[pageId]`),
        idor('TC-LPK-0068', 'POST', `${AP}/[id]/pages`, { body: { type: 'content', markdown: 'x' } }),
        idor('TC-LPK-0075', 'POST', `${AP}/[id]/images`),
        perm('TC-LPK-0002', 'GET', '/api/lesson-packages/[id]', 'anonymous'),
        missing('TC-LPK-0003', 'GET', '/api/lesson-packages/[id]', 'learner'),
        perm('TC-LPK-0006', 'PUT', '/api/lesson-packages/[id]/progress', 'anonymous'),
        missing('TC-LPK-0007', 'PUT', '/api/lesson-packages/[id]/progress', 'learner'),
        perm('TC-LPK-0010', 'GET', '/api/lesson-packages/[id]/images/[image]', 'anonymous'),
        missing('TC-LPK-0011', 'GET', '/api/lesson-packages/[id]/images/[image]', 'learner'),
        perm('TC-LPK-0014', 'POST', '/api/lesson-packages/[id]/answer', 'anonymous'),
        missing('TC-LPK-0015', 'POST', '/api/lesson-packages/[id]/answer', 'learner'),
        perm('TC-LPK-0018', 'GET', '/api/admin/lesson-packages/[id]', 'anonymous'),
        perm('TC-LPK-0019', 'GET', '/api/admin/lesson-packages/[id]', 'learner'),
        missing('TC-LPK-0021', 'GET', '/api/admin/lesson-packages/[id]', 'admin'),
        perm('TC-LPK-0024', 'PATCH', '/api/admin/lesson-packages/[id]', 'anonymous'),
        perm('TC-LPK-0025', 'PATCH', '/api/admin/lesson-packages/[id]', 'learner'),
        missing('TC-LPK-0027', 'PATCH', '/api/admin/lesson-packages/[id]', 'admin'),
        perm('TC-LPK-0031', 'DELETE', '/api/admin/lesson-packages/[id]', 'anonymous'),
        perm('TC-LPK-0032', 'DELETE', '/api/admin/lesson-packages/[id]', 'learner'),
        missing('TC-LPK-0034', 'DELETE', '/api/admin/lesson-packages/[id]', 'admin'),
        perm('TC-LPK-0038', 'POST', '/api/admin/lesson-packages/[id]/reorder', 'anonymous'),
        perm('TC-LPK-0039', 'POST', '/api/admin/lesson-packages/[id]/reorder', 'learner'),
        missing('TC-LPK-0041', 'POST', '/api/admin/lesson-packages/[id]/reorder', 'admin'),
        perm('TC-LPK-0045', 'POST', '/api/admin/lesson-packages/[id]/publish', 'anonymous'),
        perm('TC-LPK-0046', 'POST', '/api/admin/lesson-packages/[id]/publish', 'learner'),
        missing('TC-LPK-0048', 'POST', '/api/admin/lesson-packages/[id]/publish', 'admin'),
        perm('TC-LPK-0052', 'PATCH', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'anonymous'),
        perm('TC-LPK-0053', 'PATCH', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'learner'),
        missing('TC-LPK-0055', 'PATCH', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'admin'),
        perm('TC-LPK-0059', 'DELETE', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'anonymous'),
        perm('TC-LPK-0060', 'DELETE', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'learner'),
        missing('TC-LPK-0062', 'DELETE', '/api/admin/lesson-packages/[id]/pages/[pageId]', 'admin'),
        perm('TC-LPK-0066', 'POST', '/api/admin/lesson-packages/[id]/pages', 'anonymous'),
        perm('TC-LPK-0067', 'POST', '/api/admin/lesson-packages/[id]/pages', 'learner'),
        missing('TC-LPK-0069', 'POST', '/api/admin/lesson-packages/[id]/pages', 'admin'),
        perm('TC-LPK-0073', 'POST', '/api/admin/lesson-packages/[id]/images', 'anonymous'),
        perm('TC-LPK-0074', 'POST', '/api/admin/lesson-packages/[id]/images', 'learner'),
        missing('TC-LPK-0076', 'POST', '/api/admin/lesson-packages/[id]/images', 'admin'),
        perm('TC-LPK-0079', 'GET', '/api/admin/lesson-packages', 'anonymous'),
        perm('TC-LPK-0080', 'GET', '/api/admin/lesson-packages', 'learner'),
        perm('TC-LPK-0083', 'POST', '/api/admin/lesson-packages', 'anonymous'),
        perm('TC-LPK-0084', 'POST', '/api/admin/lesson-packages', 'learner'),
    ],
};
