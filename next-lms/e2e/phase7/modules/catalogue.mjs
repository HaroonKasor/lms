/*
 * Phase 7 — Catalogue, course detail, legacy course/section authoring APIs, reviews, search
 * (docs/testing/cases/catalogue.md). Seed courses 46/50 and demo-instructor are read only.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing } from '../lib/harness.mjs';
import { req, session, one, randIp } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const list = (d) => (Array.isArray(d) ? d : d?.items || d?.courses || d?.data || []);
const reviewBody = (courseId) => ({ courseId, rating: 5, comment: 'qa-p7 review' });

export default {
    name: 'catalogue',
    catalogue: 'catalogue.md',
    async setup() {
        const admin = await session('demo-admin');
        const c = await fx.certCourse();
        const u = await fx.learner('rv');
        await fx.enrol(u.cookie, c.courseId, c.roundId);
        const reader = fx.documentReader(u.cookie, c.sectionId);
        await reader.start();
        const cs = await fx.course(); // section CRUD target (keeps the review course at one section)
        const csSection = await fx.section(cs.id);
        return { admin, c, u, reader, cs: { courseId: cs.id, sectionId: csSection.id } };
    },
    tests: [
        getOk('TC-CAT-0001', '/api/uploads/image', 'learner', { path: '/api/uploads/image?file=course.png', json: false, title: 'GET /api/uploads/image serves an image to a signed-in user', check: (r) => ok(/^image\//.test(r.headers.get('content-type') || ''), 'image content-type'), expected: 'HTTP 200 with an `image/*` content type and `nosniff`.' }),
        perm('TC-CAT-0002', 'GET', '/api/uploads/image', 'anonymous'),
        t('TC-CAT-0003', 'POST /api/uploads/image rejects a non-image upload', async () => {
            const fd = new FormData(); fd.append('file', new Blob(['not an image'], { type: 'text/plain' }), 'x.txt');
            const r = await req('/api/uploads/image', { method: 'POST', cookie: await session('demo-instructor'), form: fd });
            ok([400, 403].includes(r.status), `status ${r.status} ${r.text.slice(0, 80)}`);
        }, { role: 'Instructor', type: 'validation', expected: 'HTTP 400 `Unsupported image type` (or 403 for a role that may not upload); nothing is stored.' }),
        perm('TC-CAT-0005', 'POST', '/api/uploads/image', 'anonymous'),

        getOk('TC-CAT-0007', '/api/search', 'anonymous', { path: '/api/search?q=Excel', check: (r) => ok(JSON.stringify(r.data).includes('DEMO-EXCEL') || JSON.stringify(r.data).toLowerCase().includes('excel'), 'Excel courses found'), expected: 'HTTP 200; results include the seeded Excel courses.' }),
        t('TC-CAT-0101', 'GET /api/search rejects a one-character query', async () => {
            st(await req('/api/search?q=a', { ip: randIp() }), 400, 'INVALID_QUERY');
        }, { role: 'Anonymous', type: 'boundary', data: 'q of length 1 (min 2)', expected: 'HTTP 400 `INVALID_QUERY`.' }),
        t('TC-CAT-0007R', 'GET /api/search rate-limits the 61st request from one IP', async () => {
            const ip = randIp(); let last; for (let i = 0; i < 61; i += 1) last = await req('/api/search?q=a', { ip });
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '61 requests, one IP (limit 60 / 10 min)', expected: 'The 61st request is HTTP 429 `RATE_LIMITED` with `Retry-After`.' }),

        getOk('TC-CAT-0008', '/api/instructors/[id]', 'anonymous', { path: '/api/instructors/37', check: (r) => ok(!/"email"|passwordHash/.test(r.text), 'no e-mail'), expected: 'HTTP 200 public instructor profile of demo-instructor; no e-mail or credentials.' }),
        missing('TC-CAT-0009', 'GET', '/api/instructors/[id]', 'anonymous'),
        getOk('TC-CAT-0010', '/api/catalog/courses', 'anonymous', { check: (r) => ok(list(r.data).length > 0 || r.data?.total > 0, 'catalogue has courses'), expected: 'HTTP 200 catalogue page with at least one public course.' }),
        t('TC-CAT-0102', 'GET /api/catalog/courses rejects an invalid sort', async () => {
            st(await req('/api/catalog/courses?sort=drop', { ip: randIp() }), 400, 'INVALID_QUERY');
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `INVALID_QUERY`.' }),
        t('TC-CAT-0103', 'GET /api/catalog/courses rejects pageSize 0', async () => {
            st(await req('/api/catalog/courses?page=1&pageSize=0', { ip: randIp() }), 400, 'INVALID_PAGINATION');
        }, { role: 'Anonymous', type: 'boundary', expected: 'HTTP 400 `INVALID_PAGINATION`.' }),
        t('TC-CAT-0104', 'A public QA-P7 course appears in the catalogue; a hidden draft does not', async () => {
            const pub = await fx.openCourse();
            const draft = await fx.course({ saveDraft: true });
            const r = await req(`/api/catalog/courses?q=${encodeURIComponent(fx.TAG)}&pageSize=48`, { ip: randIp() });
            st(r, 200);
            const ids = list(r.data).map((x) => Number(x.id ?? x.courseId));
            ok(ids.includes(pub.courseId), 'public course listed'); ok(!ids.includes(draft.id), 'draft hidden');
        }, { role: 'Anonymous', type: 'positive', expected: 'The public course with an open round is listed; the draft (inactive, hidden) is not.' }),

        getOk('TC-CAT-0011', '/api/courses/[id]', 'learner', { path: '/api/courses/46', check: (r) => eq((r.data?.course || r.data)?.courseCode ?? (r.data?.course || r.data)?.code, 'DEMO-GS-OPEN', 'course code'), expected: 'HTTP 200 detail of course 46 (`DEMO-GS-OPEN`).' }),
        getOk('TC-CAT-0012', '/api/courses/[id]', 'anonymous', { path: '/api/courses/46', title: 'GET /api/courses/[id] is public for a published course', expected: 'HTTP 200 (public API); no learner data.' }),
        missing('TC-CAT-0013', 'GET', '/api/courses/[id]', 'learner'),
        t('TC-CAT-0105', 'GET /api/courses/[id] rejects a non-numeric id', async () => {
            const r = await req('/api/courses/abc', { cookie: await session('demo-learner') }); st(r, 400); eq(r.data?.error, 'Invalid course id', 'legacy error');
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `{ "error": "Invalid course id" }` (anonymous requests to a non-numeric id stop at the proxy with 401).' }),

        getOk('TC-CAT-0014', '/api/courses/sections', 'admin', { path: (ctx) => `/api/courses/sections?courseId=${ctx.s.cs.courseId}`, check: (r, ctx) => ok(JSON.stringify(r.data).includes(`"id":${ctx.s.cs.sectionId}`), 'QA section listed'), expected: 'HTTP 200 listing the QA course section.' }),
        perm('TC-CAT-0015', 'GET', '/api/courses/sections', 'anonymous'),
        t('TC-CAT-0016', 'POST /api/courses/sections creates a section on the owner’s course', async ({ s }) => {
            const r = await req('/api/courses/sections', { method: 'POST', cookie: s.admin, body: { courseId: s.cs.courseId, name: `${fx.TAG} extra`, sectionType: 'lesson' } });
            st(r, 200); ok(r.data?.section?.id, 'section id');
            eq((await one('SELECT course_id c FROM sections WHERE id=?', [r.data.section.id]))?.c, s.cs.courseId, 'db course');
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true, section:{id}}`; the sections row belongs to the course.' }),
        t('TC-CAT-0017', 'POST /api/courses/sections without a name is rejected', async ({ s }) => {
            const r = await req('/api/courses/sections', { method: 'POST', cookie: s.admin, body: { courseId: s.cs.courseId } });
            st(r, 400); eq(r.data?.error, 'Section name is required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Section name is required" }`.' }),
        perm('TC-CAT-0018', 'POST', '/api/courses/sections', 'anonymous'),
        perm('TC-CAT-0106', 'POST', '/api/courses/sections', 'learner'),
        t('TC-CAT-0020', 'PUT /api/courses/sections renames a section', async ({ s }) => {
            const sec = await fx.section(s.cs.courseId);
            const r = await req('/api/courses/sections', { method: 'PUT', cookie: s.admin, body: { id: sec.id, courseId: s.cs.courseId, name: `${fx.TAG} renamed` } });
            st(r, 200); eq((await one('SELECT title FROM sections WHERE id=?', [sec.id]))?.title, `${fx.TAG} renamed`, 'db title');
        }, { role: 'Admin', expected: 'HTTP 200; sections.title is the new name.' }),
        t('TC-CAT-0021', 'PUT /api/courses/sections without an id is rejected', async ({ s }) => {
            const r = await req('/api/courses/sections', { method: 'PUT', cookie: s.admin, body: { name: 'x' } });
            st(r, 400); eq(r.data?.error, 'Section id is required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Section id is required" }`.' }),
        perm('TC-CAT-0022', 'PUT', '/api/courses/sections', 'anonymous'),
        t('TC-CAT-0024', 'DELETE /api/courses/sections removes an unused section', async ({ s }) => {
            const sec = await fx.section(s.cs.courseId);
            st(await req(`/api/courses/sections?id=${sec.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            ok(!(await one('SELECT id FROM sections WHERE id=?', [sec.id])), 'row deleted');
        }, { role: 'Admin', expected: 'HTTP 200; the sections row is gone.' }),
        t('TC-CAT-0025', 'DELETE /api/courses/sections without an id is rejected', async ({ s }) => {
            const r = await req('/api/courses/sections', { method: 'DELETE', cookie: s.admin }); st(r, 400); eq(r.data?.error, 'Missing id', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Missing id" }`.' }),
        t('TC-CAT-0107', 'DELETE /api/courses/sections refuses a section with learner progress', async ({ s }) => {
            const r = await req(`/api/courses/sections?id=${s.c.sectionId}`, { method: 'DELETE', cookie: s.admin });
            st(r, 400); ok(await one('SELECT id FROM sections WHERE id=?', [s.c.sectionId]), 'section kept');
        }, { role: 'Admin', type: 'error', expected: 'HTTP 400 (the section has learning progress); the row is kept.' }),
        perm('TC-CAT-0026', 'DELETE', '/api/courses/sections', 'anonymous'),

        getOk('TC-CAT-0028', '/api/courses', 'admin', { title: 'GET /api/courses lists courses for staff', check: (r) => ok(list(r.data).length > 0, 'courses'), bug: 'P7-BUG-006', expected: 'HTTP 200 course list without storage paths.' }),
        getOk('TC-CAT-0108', '/api/courses', 'anonymous', { path: '/api/courses?public=true', title: 'GET /api/courses?public=true is public', expected: 'HTTP 200 public course list (proxy allow-list).' }),
        perm('TC-CAT-0029', 'GET', '/api/courses', 'anonymous'),
        t('TC-CAT-0030', 'POST /api/courses (legacy) creates a course for staff', async ({ s }) => {
            const code = `${fx.TAG}-L1`;
            const r = await req('/api/courses', { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} legacy`, categoryId: await fx.categoryId(), courseCode: code } });
            st(r, 200);
            const row = await one('SELECT id FROM courses WHERE course_code=?', [code]);
            ok(row, 'db row'); fx._created.courses.push(row.id);
            s.legacyId = row.id;
        }, { role: 'Admin', expected: 'HTTP 200; a courses row with the QA course code exists.' }),
        t('TC-CAT-0031', 'POST /api/courses (legacy) without a name is rejected', async ({ s }) => {
            const r = await req('/api/courses', { method: 'POST', cookie: s.admin, body: { categoryId: 1 } }); st(r, 400); eq(r.data?.error, 'Course name is required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Course name is required" }`.' }),
        perm('TC-CAT-0032', 'POST', '/api/courses', 'anonymous'),
        perm('TC-CAT-0109', 'POST', '/api/courses', 'learner'),
        t('TC-CAT-0033', 'POST /api/courses (legacy) rejects a duplicate course code', async ({ s }) => {
            const r = await req('/api/courses', { method: 'POST', cookie: s.admin, body: { name: 'dup', categoryId: await fx.categoryId(), courseCode: 'DEMO-GS-OPEN' } });
            st(r, 409); eq((await one("SELECT COUNT(*) n FROM courses WHERE course_code='DEMO-GS-OPEN'")).n, 1, 'one course with the code');
        }, { role: 'Admin', type: 'error', expected: 'HTTP 409 `{ "error": "Course Code นี้ถูกใช้งานแล้ว…" }`; no second course.' }),
        t('TC-CAT-0034', 'PUT /api/courses (legacy) renames the QA course', async ({ s }) => {
            const r = await req('/api/courses', { method: 'PUT', cookie: s.admin, body: { id: s.legacyId, name: `${fx.TAG} legacy renamed`, categoryId: await fx.categoryId(), courseCode: `${fx.TAG}-L1` } });
            st(r, 200); eq((await one('SELECT title FROM courses WHERE id=?', [s.legacyId]))?.title, `${fx.TAG} legacy renamed`, 'db title');
        }, { role: 'Admin', expected: 'HTTP 200; courses.title updated.' }),
        t('TC-CAT-0035', 'PUT /api/courses (legacy) with an invalid id is rejected', async ({ s }) => {
            const r = await req('/api/courses', { method: 'PUT', cookie: s.admin, body: { id: 'x', name: 'n' } }); st(r, 400); eq(r.data?.error, 'Invalid course id', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Invalid course id" }`.' }),
        perm('TC-CAT-0036', 'PUT', '/api/courses', 'anonymous'),
        t('TC-CAT-0037', 'PUT /api/courses (legacy) rejects changing to an existing course code', async ({ s }) => {
            const r = await req('/api/courses', { method: 'PUT', cookie: s.admin, body: { id: s.legacyId, name: 'x', categoryId: await fx.categoryId(), courseCode: 'DEMO-GS-OPEN' } });
            st(r, 409); eq((await one('SELECT course_code c FROM courses WHERE id=?', [s.legacyId]))?.c, `${fx.TAG}-L1`, 'code unchanged');
        }, { role: 'Admin', type: 'error', expected: 'HTTP 409; the QA course keeps its code.' }),
        t('TC-CAT-0038', 'DELETE /api/courses (legacy) deletes a course without sections', async ({ s }) => {
            st(await req(`/api/courses?id=${s.legacyId}`, { method: 'DELETE', cookie: s.admin }), 200);
            ok(!(await one('SELECT id FROM courses WHERE id=?', [s.legacyId])), 'row deleted');
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true}`; the row is gone.' }),
        t('TC-CAT-0039', 'DELETE /api/courses (legacy) without an id is rejected', async ({ s }) => {
            const r = await req('/api/courses', { method: 'DELETE', cookie: s.admin }); st(r, 400); eq(r.data?.error, 'Missing id', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "Missing id" }`.' }),
        perm('TC-CAT-0040', 'DELETE', '/api/courses', 'anonymous'),

        getOk('TC-CAT-0052', '/api/course-reviews', 'anonymous', { path: '/api/course-reviews?courseId=53', title: 'GET /api/course-reviews?courseId lists public reviews', check: (r) => ok(r.text.length > 2, 'reviews body'), expected: 'HTTP 200 public reviews of seeded course 53.' }),
        perm('TC-CAT-0053', 'GET', '/api/course-reviews', 'anonymous'),
        t('TC-CAT-0110', 'POST /api/course-reviews before completing the course is refused', async ({ s }) => {
            const v = await fx.learner('rv2'); await fx.enrol(v.cookie, s.c.courseId, s.c.roundId);
            st(await req('/api/course-reviews', { method: 'POST', cookie: v.cookie, body: reviewBody(s.c.courseId) }), 403, 'NOT_ELIGIBLE');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 403 `NOT_ELIGIBLE`; no review row.' }),
        t('TC-CAT-0055', 'POST /api/course-reviews rejects rating 6', async ({ s }) => {
            st(await req('/api/course-reviews', { method: 'POST', cookie: s.u.cookie, body: { courseId: s.c.courseId, rating: 6 } }), 400, 'INVALID_RATING');
        }, { role: 'Learner', type: 'boundary', data: 'rating 6 (valid 1–5)', expected: 'HTTP 400 `INVALID_RATING`.' }),
        t('TC-CAT-0054', 'POST /api/course-reviews by a learner who completed the course creates a public review', async ({ s }) => {
            const fin = await s.reader.finish(31);
            st(fin, 200); ok(fin.data?.course?.completed, `course not completed: ${fin.text.slice(0, 200)}`);
            const r = await req('/api/course-reviews', { method: 'POST', cookie: s.u.cookie, body: reviewBody(s.c.courseId) });
            st(r, 201); ok(r.data?.review?.id, 'review id'); s.reviewId = r.data.review.id;
            st(await req('/api/course-reviews', { method: 'POST', cookie: s.u.cookie, body: reviewBody(s.c.courseId) }), 409, 'ALREADY_REVIEWED');
        }, { role: 'Learner', data: 'qa learner who completed the QA course', expected: 'HTTP 201 `{review:{id}}`; a second review → HTTP 409 `ALREADY_REVIEWED`.' }),
        t('TC-CAT-0042', 'PATCH /api/course-reviews/[id] lets the author edit the rating', async ({ s }) => {
            const r = await req(`/api/course-reviews/${s.reviewId}`, { method: 'PATCH', cookie: s.u.cookie, body: { rating: 4 } });
            st(r, 200); eq((await one('SELECT rating FROM course_reviews WHERE id=?', [s.reviewId]))?.rating, 4, 'db rating');
        }, { role: 'Learner', expected: 'HTTP 200; course_reviews.rating = 4.' }),
        t('TC-CAT-0111', 'PATCH /api/course-reviews/[id] by another learner answers 404', async ({ s }) => {
            const v = await fx.learner('rv3');
            st(await req(`/api/course-reviews/${s.reviewId}`, { method: 'PATCH', cookie: v.cookie, body: { rating: 1 } }), 404, 'NOT_FOUND');
            eq((await one('SELECT rating FROM course_reviews WHERE id=?', [s.reviewId]))?.rating, 4, 'unchanged');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 404 `NOT_FOUND` (no existence leak); the rating is unchanged.' }),
        perm('TC-CAT-0044', 'PATCH', '/api/course-reviews/[id]', 'anonymous'),
        missing('TC-CAT-0045', 'PATCH', '/api/course-reviews/[id]', 'learner', { body: { rating: 3 }, code: 'NOT_FOUND' }),
        t('TC-CAT-0047', 'DELETE /api/course-reviews/[id] lets the author delete the review', async ({ s }) => {
            const r = await req(`/api/course-reviews/${s.reviewId}`, { method: 'DELETE', cookie: s.u.cookie });
            st(r, 204); ok(!(await one('SELECT id FROM course_reviews WHERE id=?', [s.reviewId])), 'row deleted');
        }, { role: 'Learner', expected: 'HTTP 204; the review row is gone.' }),
        perm('TC-CAT-0049', 'DELETE', '/api/course-reviews/[id]', 'anonymous'),
        missing('TC-CAT-0050', 'DELETE', '/api/course-reviews/[id]', 'learner', { code: 'NOT_FOUND' }),
        t('TC-CAT-0054R', 'POST /api/course-reviews rate-limits the 21st write in a minute', async () => {
            const v = await fx.learner('rv4'); let last;
            for (let i = 0; i < 21; i += 1) last = await req('/api/course-reviews', { method: 'POST', cookie: v.cookie, body: { courseId: 1, rating: 9 } });
            st(last, 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', data: '21 writes in one minute (limit 20)', expected: 'The 21st write is HTTP 429 `RATE_LIMITED`.' }),
        perm('TC-CAT-0056', 'POST', '/api/course-reviews', 'anonymous'),

        t('TC-CAT-0058', 'POST /api/course-finder answers a valid question (AI or its coded fallback)', async () => {
            const r = await req('/api/course-finder', { method: 'POST', ip: randIp(), body: { message: 'อยากเรียน Excel' } });
            ok([200, 429, 503].includes(r.status), `status ${r.status} ${r.text.slice(0, 100)}`);
            if (r.status === 200) ok(r.data && typeof r.data === 'object', 'JSON');
        }, { role: 'Anonymous', expected: 'HTTP 200 recommendations (or a coded 429/503 when the AI provider/daily cap is unavailable); never 500.' }),
        t('TC-CAT-0059', 'POST /api/course-finder rejects an empty message', async () => {
            st(await req('/api/course-finder', { method: 'POST', ip: randIp(), body: { message: '' } }), 400, 'INVALID_MESSAGE');
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `INVALID_MESSAGE`.' }),
        t('TC-CAT-0112', 'POST /api/course-finder rejects a 501-character message', async () => {
            st(await req('/api/course-finder', { method: 'POST', ip: randIp(), body: { message: 'ก'.repeat(501) } }), 400, 'INVALID_MESSAGE');
        }, { role: 'Anonymous', type: 'boundary', expected: 'HTTP 400 `INVALID_MESSAGE` (max 500).' }),
        t('TC-CAT-0058R', 'POST /api/course-finder rate-limits the 11th request from one IP', async () => {
            const ip = randIp(); let last; for (let i = 0; i < 11; i += 1) last = await req('/api/course-finder', { method: 'POST', ip, body: { message: '' } });
            st(last, 429, 'RATE_LIMITED');
        }, { role: 'Anonymous', type: 'boundary', data: '11 requests, one IP (limit 10 / 10 min)', expected: 'The 11th is HTTP 429 `RATE_LIMITED`.' }),
        missing('TC-CAT-0062', 'GET', '/api/course-covers/[org]/[file]', 'learner', { path: '/api/course-covers/1/missing.png', title: 'GET /api/course-covers/[org]/[file] answers 404 for an unknown file' }),

        pageRenders('TC-CAT-0063', '/search', 'anonymous'),
        pageRenders('TC-CAT-0064', '/instructors/37', 'anonymous', { title: 'Page /instructors/[id] renders the seeded instructor' }),
        pageRenders('TC-CAT-0065', '/instructors/999999999', 'anonymous', { status: 404, title: 'Page /instructors/[id] handles missing target' }),
        pageRenders('TC-CAT-0066', '/courses/53/reviews', 'anonymous', { title: 'Page /courses/[id]/reviews renders for seeded course 53' }),
        pageRenders('TC-CAT-0067', '/courses/999999999/reviews', 'anonymous', { status: 404, title: 'Page /courses/[id]/reviews handles missing target' }),
        pageGate('TC-CAT-0068', '/courses/[id]/report', 'anonymous', { title: 'Page /courses/[id]/report sends Anonymous to /login' }),
        pageRenders('TC-CAT-0069', '/courses/53/report', 'learner', { title: 'Page /courses/[id]/report renders for an enrolled learner' }),
        pageRenders('TC-CAT-0070', '/courses/252/quiz', 'learner', { title: 'Page /courses/[id]/quiz renders for an enrolled learner' }),
        pageGate('TC-CAT-0071', '/courses/[id]/quiz', 'anonymous'),
        pageRenders('TC-CAT-0072', '/courses/999999999/quiz', 'learner', { status: 404, title: 'Page /courses/[id]/quiz handles missing target' }),
        pageRenders('TC-CAT-0073', '/courses', 'anonymous'),
        pageRenders('TC-CAT-0074', '/courses/46', 'anonymous', { title: 'Page /courses/[id] renders seeded course 46' }),
        pageRenders('TC-CAT-0075', '/courses/999999999', 'anonymous', { status: 404, title: 'Page /courses/[id] handles missing target' }),
        pageRenders('TC-CAT-0076', '/courses/50/learn', 'learner', { title: 'Page /courses/[id]/learn renders for the enrolled learner' }),
        pageGate('TC-CAT-0077', '/courses/[id]/learn', 'anonymous'),
        pageRenders('TC-CAT-0078', '/courses/999999999/learn', 'learner', { status: 404, title: 'Page /courses/[id]/learn handles missing target' }),
        pageRenders('TC-CAT-0079', '/courses/54/play', 'learner', { title: 'Page /courses/[id]/play renders for the enrolled learner' }),
        pageGate('TC-CAT-0080', '/courses/[id]/play', 'anonymous'),
        pageRenders('TC-CAT-0081', '/courses/999999999/play', 'learner', { status: 404, title: 'Page /courses/[id]/play handles missing target' }),
        pageGate('TC-CAT-0082', '/courses/[id]/complete', 'anonymous', { title: 'Page /courses/[id]/complete sends Anonymous to /login' }),
        pageRenders('TC-CAT-0083', '/courses/53/complete', 'learner', { title: 'Page /courses/[id]/complete renders for a learner who completed course 53' }),
    ],
};
