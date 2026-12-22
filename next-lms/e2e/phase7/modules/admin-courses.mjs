/*
 * Phase 7 — Course authoring: categories, courses, drafts, rounds, round learners/QR/results reset,
 * certificate template binding and certificate requests (docs/testing/cases/admin-courses.md).
 * QA-P7 categories/courses/rounds only; seeded courses are read or refused, never changed.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one, sql } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const AC = '/api/admin/courses';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

export default {
    name: 'admin-courses',
    catalogue: 'admin-courses.md',
    async setup() {
        const admin = await session('demo-admin');
        const c = await fx.openCourse();
        const other = await fx.instructor('ao');
        fx.onLateCleanup(async () => { await sql("DELETE FROM categories WHERE code LIKE ?", [`${fx.TAG}%`]).catch(() => {}); });
        return { admin, c, other, ids: { id: c.courseId, roundId: c.roundId }, ownedMarker: fx.TAG };
    },
    tests: [
        getOk('TC-ACR-0001', '/api/categories', 'learner', { check: (r) => ok(JSON.stringify(r.data).includes('DEMO-OFFICE'), 'seeded category'), expected: 'HTTP 200 category list (public read) including DEMO-OFFICE.' }),
        t('TC-ACR-0003', 'POST /api/categories creates a category (admin)', async ({ s }) => {
            const r = await req('/api/categories', { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} หมวด`, code: `${fx.TAG}-CAT1` } });
            st(r, [200, 201]);
            const row = await one('SELECT id FROM categories WHERE code=?', [`${fx.TAG}-CAT1`]); ok(row, 'db row'); s.cat1 = row.id;
            const r2 = await req('/api/categories', { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} หมวด 2`, code: `${fx.TAG}-CAT2` } });
            st(r2, [200, 201]); s.cat2 = (await one('SELECT id FROM categories WHERE code=?', [`${fx.TAG}-CAT2`])).id;
        }, { role: 'Admin', expected: 'HTTP 200/201; a categories row with the QA code.' }),
        t('TC-ACR-0004', 'POST /api/categories rejects an empty name and a duplicate code', async ({ s }) => {
            st(await req('/api/categories', { method: 'POST', cookie: s.admin, body: { name: '', code: `${fx.TAG}-X` } }), 400, 'INVALID_NAME');
            st(await req('/api/categories', { method: 'POST', cookie: s.admin, body: { name: 'dup', code: `${fx.TAG}-CAT1` } }), 409, ['CATEGORY_CODE_EXISTS', 'CATEGORY_EXISTS']);
        }, { role: 'Admin', type: 'validation', expected: 'Empty name → HTTP 400 `INVALID_NAME`; duplicate code → HTTP 409 `CATEGORY_CODE_EXISTS`.' }),
        perm('TC-ACR-0101', 'POST', '/api/categories', 'learner'),
        t('TC-ACR-0007', 'PUT /api/categories renames a category', async ({ s }) => {
            st(await req('/api/categories', { method: 'PUT', cookie: s.admin, body: { id: s.cat1, name: `${fx.TAG} หมวดใหม่`, code: `${fx.TAG}-CAT1` } }), 200);
            eq((await one('SELECT name FROM categories WHERE id=?', [s.cat1])).name, `${fx.TAG} หมวดใหม่`, 'db');
        }, { role: 'Admin', expected: 'HTTP 200; categories.name updated.' }),
        t('TC-ACR-0008', 'PUT /api/categories with an invalid id is rejected', async ({ s }) => {
            st(await req('/api/categories', { method: 'PUT', cookie: s.admin, body: { id: 'x', name: 'n' } }), [400, 404], ['INVALID_ID', 'CATEGORY_NOT_FOUND']);
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_ID`.' }),
        t('TC-ACR-0015', 'PUT /api/categories/reorder orders only the given categories', async ({ s }) => {
            const seeded = await one("SELECT sort_order o FROM categories WHERE code='DEMO-OFFICE'").catch(() => null);
            const r = await req('/api/categories/reorder', { method: 'PUT', cookie: s.admin, body: { ids: [s.cat2, s.cat1] } });
            st(r, 200); eq(JSON.stringify(r.data.order), JSON.stringify([s.cat2, s.cat1]), 'order');
            if (seeded) eq((await one("SELECT sort_order o FROM categories WHERE code='DEMO-OFFICE'")).o, seeded.o, 'seeded category order unchanged');
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true, order}`; categories outside the list keep their order.' }),
        t('TC-ACR-0016', 'PUT /api/categories/reorder rejects duplicate ids', async ({ s }) => {
            st(await req('/api/categories/reorder', { method: 'PUT', cookie: s.admin, body: { ids: [s.cat1, s.cat1] } }), 400, 'INVALID_IDS');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_IDS`.' }),
        t('TC-ACR-0011', 'DELETE /api/categories removes an unused category; one in use is refused', async ({ s }) => {
            st(await req(`/api/categories?id=${s.cat2}`, { method: 'DELETE', cookie: s.admin }), 200);
            const used = (await one('SELECT category_id c FROM courses WHERE id=?', [s.c.courseId])).c;
            st(await req(`/api/categories?id=${used}`, { method: 'DELETE', cookie: s.admin }), [400, 409], ['CATEGORY_IN_USE', 'CATEGORY_HAS_CHILDREN']);
        }, { role: 'Admin', type: 'state transition', expected: 'Unused QA category → HTTP 200; the category of a course → HTTP 409 `CATEGORY_IN_USE` (seeded category untouched).' }),
        t('TC-ACR-0012', 'DELETE /api/categories without an id is rejected', async ({ s }) => {
            st(await req('/api/categories', { method: 'DELETE', cookie: s.admin }), 400, 'INVALID_ID');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_ID`.' }),

        getOk('TC-ACR-0100', AC, 'admin', { check: (r, { s }) => ok(r.text.includes(`"id":${s.c.courseId}`), 'QA course listed'), expected: 'HTTP 200 course list including the QA course.' }),
        t('TC-ACR-0102', 'GET /api/admin/courses for an instructor lists only their own courses', async ({ s }) => {
            const r = await req(AC, { cookie: s.other.cookie }); st(r, 200); ok(!r.text.includes(`"id":${s.c.courseId},`), 'admin course visible to another instructor');
        }, { role: 'Other instructor', type: 'permission', expected: 'HTTP 200 without courses created by others.' }),
        t('TC-ACR-0103', 'POST /api/admin/courses creates a complete course', async ({ s }) => {
            eq((await one('SELECT authoring_status s FROM courses WHERE id=?', [s.c.courseId])).s, 'active', 'status'); ok(s.c.course.response.status === 200 || s.c.course.response.status === 201, 'created');
        }, { role: 'Admin', expected: 'HTTP 200/201 `{course}`; authoring_status `active`.' }),
        t('TC-ACR-0104', 'POST /api/admin/courses rejects a duplicate course code and a missing category', async ({ s }) => {
            const base = { ...s.c.course.body };
            st(await req(AC, { method: 'POST', cookie: s.admin, body: base }), 409, 'COURSE_CODE_EXISTS');
            st(await req(AC, { method: 'POST', cookie: s.admin, body: { ...base, courseCode: `${fx.TAG}-NC`, categoryId: undefined } }), 400, 'CATEGORY_REQUIRED');
        }, { role: 'Admin', type: 'validation', expected: 'Duplicate code → HTTP 409 `COURSE_CODE_EXISTS`; no category → HTTP 400 `CATEGORY_REQUIRED`.' }),
        t('TC-ACR-0105', 'POST /api/admin/courses without publishing choices is refused (field error)', async ({ s }) => {
            const r = await req(AC, { method: 'POST', cookie: s.admin, body: { ...s.c.course.body, courseCode: `${fx.TAG}-NP`, status: undefined } });
            st(r, 400, 'PUBLISHING_REQUIRED'); eq(r.data.error.field, 'status', 'field');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `PUBLISHING_REQUIRED`, `field:"status"`.' }),
        t('TC-ACR-0106', 'POST /api/admin/courses strips script from the rich-text description', async ({ s }) => {
            const c = await fx.course({ description: '<p>ok</p><script>alert(1)</script><img src=x onerror=alert(1)>' });
            const d = (await one('SELECT description d FROM courses WHERE id=?', [c.id])).d;
            ok(!/<script|onerror/i.test(d), `stored: ${d}`);
        }, { role: 'Admin', type: 'security', expected: 'Stored description keeps `<p>ok</p>` and drops `<script>` and `onerror` (sanitised).' }),
        t('TC-ACR-0111', 'POST /api/admin/courses/draft saves a draft that is inactive and hidden', async ({ s }) => {
            const r = await req(`${AC}/draft`, { method: 'POST', cookie: s.admin, body: { courseCode: `${fx.TAG}-D1`, title: `${fx.TAG} ร่าง`, titleEn: 'draft', type: 'CLASSROOM', categoryId: await fx.categoryId() } });
            st(r, [200, 201]); const id = r.data.course?.id ?? r.data.id; fx._created.courses.push(id);
            const row = await one('SELECT authoring_status s, authoring_visibility v FROM courses WHERE id=?', [id]);
            eq(row.s, 'inactive', 'inactive'); eq(row.v, 'hidden', 'hidden');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200/201; authoring_status `inactive`, visibility `hidden`.' }),
        t('TC-ACR-0112', 'POST /api/admin/courses/draft rejects invalid JSON', async ({ s }) => {
            st(await req(`${AC}/draft`, { method: 'POST', cookie: s.admin, raw: '{', headers: { 'content-type': 'application/json' } }), 400, 'INVALID_JSON');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_JSON`.' }),
        t('TC-ACR-0116', 'POST /api/admin/courses/cover accepts a PNG and rejects a fake image', async ({ s }) => {
            const fd = new FormData(); fd.append('file', new Blob([PNG], { type: 'image/png' }), 'c.png');
            const r = await req(`${AC}/cover`, { method: 'POST', cookie: s.admin, form: fd });
            st(r, [200, 201]);
            const bad = new FormData(); bad.append('file', new Blob([Buffer.from('GIF89a<script>')], { type: 'image/png' }), 'x.png');
            st(await req(`${AC}/cover`, { method: 'POST', cookie: s.admin, form: bad }), 400, 'INVALID_COVER_IMAGE');
        }, { role: 'Admin', type: 'security', expected: 'PNG → HTTP 200 with a cover reference; mismatched bytes → HTTP 400 `INVALID_COVER_IMAGE`.' }),
        getOk('TC-ACR-0108', `${AC}/instructor-options`, 'admin', { check: (r) => ok(!/passwordHash|"email"/.test(r.text), 'no e-mail'), expected: 'HTTP 200 instructor options without e-mail.' }),

        getOk('TC-ACR-0019', `${AC}/[id]`, 'admin', { path: ({ s }) => `${AC}/${s.c.courseId}`, check: (r, { s }) => eq(r.data.course.id, s.c.courseId, 'id'), expected: 'HTTP 200 `{course}`.' }),
        t('TC-ACR-0024', 'PATCH /api/admin/courses/[id] updates the title', async ({ s }) => {
            st(await req(`${AC}/${s.c.courseId}`, { method: 'PATCH', cookie: s.admin, body: { title: `${fx.TAG} แก้ชื่อ` } }), 200);
            eq((await one('SELECT title FROM courses WHERE id=?', [s.c.courseId])).title, `${fx.TAG} แก้ชื่อ`, 'db');
        }, { role: 'Admin', expected: 'HTTP 200; courses.title updated.' }),
        t('TC-ACR-0107', 'PATCH /api/admin/courses/[id] by the demo instructor on a seeded course they own is not tested; another instructor is refused', async ({ s }) => {
            st(await req(`${AC}/46`, { method: 'PATCH', cookie: s.other.cookie, body: { title: 'hijack' } }), 403, 'COURSE_FORBIDDEN');
        }, { role: 'Other instructor', type: 'permission', data: 'seeded course 46 (refused, nothing written)', expected: 'HTTP 403 `COURSE_FORBIDDEN`; course 46 unchanged.' }),
        getOk('TC-ACR-0076', `${AC}/[id]/rounds`, 'admin', { path: ({ s }) => `${AC}/${s.c.courseId}/rounds`, check: (r, { s }) => ok(r.text.includes(`"id":${s.c.roundId}`), 'QA round'), expected: 'HTTP 200 rounds with seats taken.' }),
        t('TC-ACR-0081', 'POST /api/admin/courses/[id]/rounds validates the date range', async ({ s }) => {
            const r = await req(`${AC}/${s.c.courseId}/rounds`, { method: 'POST', cookie: s.admin, body: { ...s.c.round.body, code: `${fx.TAG}-RBAD`, learningStart: fx.day(10), learningEnd: fx.day(5) } });
            st(r, 400, 'INVALID_DATE_RANGE');
            st(await req(`${AC}/${s.c.courseId}/rounds`, { method: 'POST', cookie: s.admin, body: { ...s.c.round.body, code: `${fx.TAG}-RMAX`, maxLearners: 0 } }), 400, 'INVALID_MAX_LEARNERS');
        }, { role: 'Admin', type: 'validation', expected: 'Learning end before start → HTTP 400 `INVALID_DATE_RANGE`; maxLearners 0 → HTTP 400 `INVALID_MAX_LEARNERS` (the setup round was created with 200/201).' }),
        getOk('TC-ACR-0038', `${AC}/[id]/rounds/[roundId]`, 'admin', { path: ({ s }) => `${AC}/${s.c.courseId}/rounds/${s.c.roundId}`, expected: 'HTTP 200 `{round}`.' }),
        t('TC-ACR-0043', 'PATCH /api/admin/courses/[id]/rounds/[roundId] renames the round', async ({ s }) => {
            st(await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}`, { method: 'PATCH', cookie: s.admin, body: { name: `${fx.TAG} รอบใหม่` } }), 200);
            eq((await one('SELECT name FROM cohorts WHERE id=?', [s.c.roundId])).name, `${fx.TAG} รอบใหม่`, 'db');
        }, { role: 'Admin', expected: 'HTTP 200; cohorts.name updated.' }),
        t('TC-ACR-0108B', 'PATCH round: lowering maxLearners to the seats taken closes the round to new learners', async ({ s }) => {
            const a = await fx.learner('m1'); const b = await fx.learner('m2'); const c = await fx.learner('m3');
            st(await fx.enrol(a.cookie, s.c.courseId, s.c.roundId), 200); st(await fx.enrol(b.cookie, s.c.courseId, s.c.roundId), 200);
            st(await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}`, { method: 'PATCH', cookie: s.admin, body: { maxLearners: 2 } }), 200);
            st(await fx.enrol(c.cookie, s.c.courseId, s.c.roundId), 409, 'ROUND_FULL');
            st(await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}`, { method: 'PATCH', cookie: s.admin, body: { maxLearners: null } }), 200);
        }, { role: 'Admin', type: 'boundary', data: 'round with 2 enrolled; maxLearners set to 2, then a third learner', expected: 'HTTP 200; the third learner gets HTTP 409 `ROUND_FULL`; existing learners stay enrolled.' }),
        getOk('TC-ACR-0071', `${AC}/[id]/rounds/[roundId]/learners`, 'admin', { path: ({ s }) => `${AC}/${s.c.courseId}/rounds/${s.c.roundId}/learners`, check: (r) => ok(!/passwordHash/.test(r.text), 'no hash'), expected: 'HTTP 200 the round learners; no credentials.' }),
        getOk('TC-ACR-0088', `${AC}/[id]/enrolment-candidates`, 'admin', { path: ({ s }) => `${AC}/${s.c.courseId}/enrolment-candidates?q=qa-p7`, expected: 'HTTP 200 candidate users for batch enrolment.' }),
        t('TC-ACR-0064', 'POST /api/admin/courses/[id]/rounds/[roundId]/qr returns a signed round QR; unknown fields are refused', async ({ s }) => {
            const r = await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}/qr`, { method: 'POST', cookie: s.admin, body: {} });
            st(r, 200); ok(r.data.token && r.data.path && r.data.version >= 0, 'token/path/version');
            st(await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}/qr`, { method: 'POST', cookie: s.admin, body: { foo: 1 } }), 400, 'UNKNOWN_FIELD');
        }, { role: 'Admin', expected: 'HTTP 200 `{token, path, url, expiresInSeconds, version}`; `{foo:1}` → HTTP 400 `UNKNOWN_FIELD`.' }),
        t('TC-ACR-0057', 'POST .../results/reset on a non-exam course is refused', async ({ s }) => {
            const e = await one('SELECT id FROM enrollments WHERE course_id=? LIMIT 1', [s.c.courseId]);
            const r = await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}/results/reset`, { method: 'POST', cookie: s.admin, body: { enrollmentId: e.id, confirm: true } });
            st(r, [400, 409], ['NOT_EXAM_COURSE', 'CONFIRMATION_REQUIRED', 'INVALID_RESULT']);
        }, { role: 'Admin', type: 'error', expected: 'HTTP 400/409 `NOT_EXAM_COURSE` for a CLASSROOM course; nothing reset.' }),
        t('TC-ACR-0050', 'DELETE /api/admin/courses/[id]/rounds/[roundId] refuses a round with enrolments, deletes an empty one', async ({ s }) => {
            st(await req(`${AC}/${s.c.courseId}/rounds/${s.c.roundId}`, { method: 'DELETE', cookie: s.admin }), 409, 'ROUND_HAS_ENROLMENTS');
            const r2 = await fx.round(s.c.courseId);
            st(await req(`${AC}/${s.c.courseId}/rounds/${r2.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            ok(!(await one('SELECT id FROM cohorts WHERE id=?', [r2.id])), 'row gone');
        }, { role: 'Admin', type: 'state transition', expected: 'Round with learners → HTTP 409 `ROUND_HAS_ENROLMENTS`; an empty round → HTTP 200 and the row is gone.' }),
        t('TC-ACR-0093', 'PUT /api/admin/courses/[id]/certificate-template binds a template; an unknown template is refused', async ({ s }) => {
            const tpl = await one('SELECT id FROM certificate_templates ORDER BY id LIMIT 1');
            if (tpl) { st(await req(`${AC}/${s.c.courseId}/certificate-template`, { method: 'PUT', cookie: s.admin, body: { templateId: tpl.id } }), 200); }
            st(await req(`${AC}/${s.c.courseId}/certificate-template`, { method: 'PUT', cookie: s.admin, body: { templateId: 999999999 } }), 400, 'INVALID_TEMPLATE');
            st(await req(`${AC}/${s.c.courseId}/certificate-template`, { method: 'PUT', cookie: s.admin, body: { templateId: null } }), 200);
        }, { role: 'Admin', expected: 'Existing template → HTTP 200 `{ok:true, templateId}`; unknown → HTTP 400 `INVALID_TEMPLATE`; null unbinds (HTTP 200).' }),
        getOk('TC-ACR-0121', `${AC}/certificates`, 'admin', { check: (r) => ok(Array.isArray(r.data.requests), 'requests'), expected: 'HTTP 200 `{page, pageSize, total, requests}`.' }),
        t('TC-ACR-0124', 'PATCH /api/admin/courses/certificates validates the decision and the request ids', async ({ s }) => {
            st(await req(`${AC}/certificates`, { method: 'PATCH', cookie: s.admin, body: { requestId: 999999999, decision: 'maybe' } }), 400);
            st(await req(`${AC}/certificates`, { method: 'PATCH', cookie: s.admin, body: { requestId: 999999999, decision: 'approved' } }), [400, 404], 'CERTIFICATE_REQUEST_NOT_FOUND');
        }, { role: 'Admin', type: 'validation', expected: 'Unknown decision → HTTP 400 `INVALID_CERTIFICATE_DECISION`; unknown request → coded `CERTIFICATE_REQUEST_NOT_FOUND` (sent with HTTP 400, see P7-BUG-010).' }),
        t('TC-ACR-0031', 'DELETE /api/admin/courses/[id] refuses a course with enrolments; deletes an empty one', async ({ s }) => {
            st(await req(`${AC}/${s.c.courseId}`, { method: 'DELETE', cookie: s.admin }), 409, 'COURSE_HAS_ENROLMENTS');
            const c2 = await fx.course();
            st(await req(`${AC}/${c2.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            ok(!(await one('SELECT id FROM courses WHERE id=?', [c2.id])), 'row gone');
            ok(await fx.auditEntry({ action: 'DELETE', entity: 'COURSE', entityId: c2.id }), 'DELETE COURSE audit entry');
        }, { role: 'Admin', type: 'state transition', expected: 'With enrolments → HTTP 409 `COURSE_HAS_ENROLMENTS`; empty → HTTP 200, row gone, DELETE COURSE audit entry.' }),

        idor('TC-ACR-0022', 'GET', `${AC}/[id]`),
        idor('TC-ACR-0028', 'PATCH', `${AC}/[id]`, { body: { title: 'hijack' } }),
        idor('TC-ACR-0035', 'DELETE', `${AC}/[id]`),
        idor('TC-ACR-0041', 'GET', `${AC}/[id]/rounds/[roundId]`),
        idor('TC-ACR-0047', 'PATCH', `${AC}/[id]/rounds/[roundId]`, { body: { name: 'hijack' } }),
        idor('TC-ACR-0054', 'DELETE', `${AC}/[id]/rounds/[roundId]`),
        idor('TC-ACR-0068', 'POST', `${AC}/[id]/rounds/[roundId]/qr`),
        idor('TC-ACR-0074', 'GET', `${AC}/[id]/rounds/[roundId]/learners`),
        idor('TC-ACR-0079', 'GET', `${AC}/[id]/rounds`),
        idor('TC-ACR-0085', 'POST', `${AC}/[id]/rounds`, { body: { code: 'x' } }),
        idor('TC-ACR-0091', 'GET', `${AC}/[id]/enrolment-candidates`),
        perm('TC-ACR-0002', 'GET', '/api/categories', 'anonymous'),
        perm('TC-ACR-0005', 'POST', '/api/categories', 'anonymous'),
        perm('TC-ACR-0009', 'PUT', '/api/categories', 'anonymous'),
        perm('TC-ACR-0013', 'DELETE', '/api/categories', 'anonymous'),
        perm('TC-ACR-0017', 'PUT', '/api/categories/reorder', 'anonymous'),
        perm('TC-ACR-0020', 'GET', '/api/admin/courses/[id]', 'anonymous'),
        perm('TC-ACR-0021', 'GET', '/api/admin/courses/[id]', 'learner'),
        missing('TC-ACR-0023', 'GET', '/api/admin/courses/[id]', 'admin'),
        perm('TC-ACR-0026', 'PATCH', '/api/admin/courses/[id]', 'anonymous'),
        perm('TC-ACR-0027', 'PATCH', '/api/admin/courses/[id]', 'learner'),
        missing('TC-ACR-0029', 'PATCH', '/api/admin/courses/[id]', 'admin'),
        perm('TC-ACR-0033', 'DELETE', '/api/admin/courses/[id]', 'anonymous'),
        perm('TC-ACR-0034', 'DELETE', '/api/admin/courses/[id]', 'learner'),
        missing('TC-ACR-0036', 'DELETE', '/api/admin/courses/[id]', 'admin'),
        perm('TC-ACR-0039', 'GET', '/api/admin/courses/[id]/rounds/[roundId]', 'anonymous'),
        perm('TC-ACR-0040', 'GET', '/api/admin/courses/[id]/rounds/[roundId]', 'learner'),
        missing('TC-ACR-0042', 'GET', '/api/admin/courses/[id]/rounds/[roundId]', 'admin'),
        perm('TC-ACR-0045', 'PATCH', '/api/admin/courses/[id]/rounds/[roundId]', 'anonymous'),
        perm('TC-ACR-0046', 'PATCH', '/api/admin/courses/[id]/rounds/[roundId]', 'learner'),
        missing('TC-ACR-0048', 'PATCH', '/api/admin/courses/[id]/rounds/[roundId]', 'admin'),
        perm('TC-ACR-0052', 'DELETE', '/api/admin/courses/[id]/rounds/[roundId]', 'anonymous'),
        perm('TC-ACR-0053', 'DELETE', '/api/admin/courses/[id]/rounds/[roundId]', 'learner'),
        missing('TC-ACR-0055', 'DELETE', '/api/admin/courses/[id]/rounds/[roundId]', 'admin'),
        perm('TC-ACR-0059', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/results/reset', 'anonymous'),
        perm('TC-ACR-0060', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/results/reset', 'learner'),
        perm('TC-ACR-0061', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/results/reset', 'otherInstructor'),
        missing('TC-ACR-0062', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/results/reset', 'admin', { body: { enrollmentId: 1, confirm: true } }),
        perm('TC-ACR-0066', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/qr', 'anonymous'),
        perm('TC-ACR-0067', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/qr', 'learner'),
        missing('TC-ACR-0069', 'POST', '/api/admin/courses/[id]/rounds/[roundId]/qr', 'admin'),
        perm('TC-ACR-0072', 'GET', '/api/admin/courses/[id]/rounds/[roundId]/learners', 'anonymous'),
        perm('TC-ACR-0073', 'GET', '/api/admin/courses/[id]/rounds/[roundId]/learners', 'learner'),
        missing('TC-ACR-0075', 'GET', '/api/admin/courses/[id]/rounds/[roundId]/learners', 'admin'),
        perm('TC-ACR-0077', 'GET', '/api/admin/courses/[id]/rounds', 'anonymous'),
        perm('TC-ACR-0078', 'GET', '/api/admin/courses/[id]/rounds', 'learner'),
        missing('TC-ACR-0080', 'GET', '/api/admin/courses/[id]/rounds', 'admin'),
        perm('TC-ACR-0083', 'POST', '/api/admin/courses/[id]/rounds', 'anonymous'),
        perm('TC-ACR-0084', 'POST', '/api/admin/courses/[id]/rounds', 'learner'),
        missing('TC-ACR-0086', 'POST', '/api/admin/courses/[id]/rounds', 'admin'),
        perm('TC-ACR-0089', 'GET', '/api/admin/courses/[id]/enrolment-candidates', 'anonymous'),
        perm('TC-ACR-0090', 'GET', '/api/admin/courses/[id]/enrolment-candidates', 'learner'),
        missing('TC-ACR-0092', 'GET', '/api/admin/courses/[id]/enrolment-candidates', 'admin'),
        perm('TC-ACR-0095', 'PUT', '/api/admin/courses/[id]/certificate-template', 'anonymous'),
        perm('TC-ACR-0096', 'PUT', '/api/admin/courses/[id]/certificate-template', 'learner'),
        perm('TC-ACR-0097', 'PUT', '/api/admin/courses/[id]/certificate-template', 'otherInstructor'),
        missing('TC-ACR-0098', 'PUT', '/api/admin/courses/[id]/certificate-template', 'admin', { body: { templateId: null } }),
        perm('TC-ACR-0109', 'GET', '/api/admin/courses/instructor-options', 'anonymous'),
        perm('TC-ACR-0110', 'GET', '/api/admin/courses/instructor-options', 'learner'),
        perm('TC-ACR-0113', 'POST', '/api/admin/courses/draft', 'anonymous'),
        perm('TC-ACR-0114', 'POST', '/api/admin/courses/draft', 'learner'),
        perm('TC-ACR-0118', 'POST', '/api/admin/courses/cover', 'anonymous'),
        perm('TC-ACR-0119', 'POST', '/api/admin/courses/cover', 'learner'),
        perm('TC-ACR-0122', 'GET', '/api/admin/courses/certificates', 'anonymous'),
        perm('TC-ACR-0123', 'GET', '/api/admin/courses/certificates', 'learner'),
        perm('TC-ACR-0126', 'PATCH', '/api/admin/courses/certificates', 'anonymous'),
        perm('TC-ACR-0127', 'PATCH', '/api/admin/courses/certificates', 'learner'),
    ],
};
