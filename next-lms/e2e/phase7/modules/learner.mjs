/*
 * Phase 7 — Learner dashboard, notifications and section-progress completion
 * (docs/testing/cases/learner.md). Mutations use qa-p7 learners and QA-P7 courses only.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders } from '../lib/harness.mjs';
import { req, session, one } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

export default {
    name: 'learner',
    catalogue: 'learner.md',
    async setup() {
        const c = await fx.certCourse();
        const u = await fx.learner('lc');
        const e = await fx.enrol(u.cookie, c.courseId, c.roundId);
        if (e.status !== 200) throw new Error(`setup enrol ${e.status}`);
        const reader = fx.documentReader(u.cookie, c.sectionId);
        const first = await reader.start();
        if (first.status !== 200) throw new Error(`first beacon ${first.status} ${first.text.slice(0, 120)}`);
        return { c, u, reader, enrollmentId: Number(e.data.enrollment.id) };
    },
    tests: [
        perm('TC-DSH-0002', 'GET', '/api/my-learning-summary', 'anonymous'),
        perm('TC-DSH-0004', 'GET', '/api/notifications', 'anonymous'),
        perm('TC-DSH-0007', 'PATCH', '/api/notifications', 'anonymous'),
        pageGate('TC-DSH-0011', '/learner-dashboard', 'anonymous'),
        pageGate('TC-DSH-0013', '/notifications', 'anonymous'),
        pageGate('TC-DSH-0015', '/my-notes', 'anonymous'),
        pageGate('TC-DSH-0017', '/my-learning', 'anonymous'),
        pageGate('TC-DSH-0019', '/my-courses', 'anonymous'),
        pageGate('TC-DSH-0021', '/dashboard', 'anonymous'),
        pageGate('TC-DSH-0101', '/training-results', 'anonymous'),
        pageRenders('TC-DSH-0009', '/training-results', 'learner', { title: 'Page /training-results renders for Learner' }),
        pageRenders('TC-DSH-0010', '/learner-dashboard', 'learner'),
        pageRenders('TC-DSH-0012', '/notifications', 'learner'),
        pageRenders('TC-DSH-0014', '/my-notes', 'learner'),
        pageRenders('TC-DSH-0016', '/my-learning', 'learner'),
        pageRenders('TC-DSH-0018', '/my-courses', 'learner'),
        pageRenders('TC-DSH-0020', '/dashboard', 'learner'),

        t('TC-DSH-0001', 'GET /api/my-learning-summary counts the learner’s own enrolment', async ({ s }) => {
            const r = await req('/api/my-learning-summary', { cookie: s.u.cookie });
            st(r, 200);
            eq(r.data?.totals?.totalCourses, 1, 'totalCourses');
            ok((r.data?.courses || []).some((c) => Number(c.courseId) === s.c.courseId), 'QA course listed');
            ok(!/passwordHash|"email"/.test(r.text), 'no credentials or e-mail in the summary');
        }, { role: 'Learner', data: 'qa-p7 learner enrolled in one QA-P7 course', expected: 'HTTP 200; `totals.totalCourses` = 1 and `courses[]` contains the QA course; no e-mail or hash.' }),

        t('TC-DSH-0003', 'GET /api/notifications returns the caller’s paged notifications', async () => {
            const r = await req('/api/notifications?limit=5', { cookie: await session('demo-learner') });
            st(r, 200);
            ok(Array.isArray(r.data?.items) && Number.isInteger(r.data?.unreadCount) && r.data.limit === 5, 'shape {items, unreadCount, limit}');
            ok(r.data.items.every((n) => n.id && n.title), 'items have id and title');
        }, { role: 'Learner', data: 'demo-learner (read only)', expected: 'HTTP 200 `{page, limit:5, totalCount, unreadCount, items[]}`.' }),

        t('TC-DSH-0005', 'PATCH /api/notifications MARK_ALL_READ clears the caller’s unread count', async () => {
            const u = await fx.learner('nt');
            const r = await req('/api/notifications', { method: 'PATCH', cookie: u.cookie, body: { action: 'MARK_ALL_READ' } });
            st(r, 200); eq(r.data?.success, true, 'success'); ok(Number.isInteger(r.data?.count), 'count');
            eq((await req('/api/notifications', { cookie: u.cookie })).data?.unreadCount, 0, 'unreadCount');
        }, { role: 'Learner', data: 'fresh qa-p7 learner', expected: 'HTTP 200 `{success:true, count}`; a following GET shows `unreadCount:0`.' }),

        t('TC-DSH-0006', 'PATCH /api/notifications rejects an unknown action', async () => {
            const u = await fx.learner('nt2');
            const r = await req('/api/notifications', { method: 'PATCH', cookie: u.cookie, body: { action: 'DELETE_ALL' } });
            st(r, 400); eq(r.data?.error, 'Unsupported action', 'legacy error');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `{ "error": "Unsupported action" }`.' }),

        t('TC-DSH-0102', 'PATCH /api/notifications MARK_READ cannot mark another user’s notification', async () => {
            const u = await fx.learner('nt3');
            const before = await one('SELECT read_at r FROM notification_recipients WHERE notification_id=1 AND user_id=38');
            const r = await req('/api/notifications', { method: 'PATCH', cookie: u.cookie, body: { action: 'MARK_READ', notificationId: 1 } });
            st(r, 404); eq(r.data?.error, 'Notification not found', 'legacy error');
            eq((await one('SELECT read_at r FROM notification_recipients WHERE notification_id=1 AND user_id=38'))?.r, before?.r, 'demo-learner read state unchanged');
        }, { role: 'Learner', type: 'permission', data: 'notification 1 belongs to demo-learner', expected: 'HTTP 404 `Notification not found`; the owner’s read state is unchanged.' }),

        t('TC-DSH-0103', 'POST /api/learning/sections/[id]/progress refuses a learner who is not enrolled', async ({ s }) => {
            const v = await fx.learner('ne');
            const r = await fx.beacon(v.cookie, s.c.sectionId, { watchedDelta: 5 });
            st(r, 403, 'NOT_ENROLLED');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `NOT_ENROLLED`; no learning_progress row.' }),

        t('TC-DSH-0104', 'POST /api/learning/sections/[id]/progress refuses a pending enrolment', async () => {
            const c = await fx.certCourse({}, { approval: 'admin' });
            const v = await fx.learner('pe');
            st(await fx.enrol(v.cookie, c.courseId, c.roundId), 200);
            st(await fx.beacon(v.cookie, c.sectionId, { watchedDelta: 5 }), 403, 'PENDING_APPROVAL');
        }, { role: 'Pending learner', type: 'permission', bug: 'P7-BUG-003', expected: 'HTTP 403 `PENDING_APPROVAL` (docs/specs/phase2-learner.md, Access).' }),

        t('TC-DSH-0105', 'POST /api/learning/sections/[id]/progress validates watchedDelta (0..3600)', async ({ s }) => {
            for (const bad of [-1, 3601, '5']) st(await fx.beacon(s.u.cookie, s.c.sectionId, { watchedDelta: bad }), 400, 'INVALID_PROGRESS');
        }, { role: 'Learner', type: 'boundary', data: 'watchedDelta -1, 3601, "5"', expected: 'Each → HTTP 400 `INVALID_PROGRESS`.' }),

        t('TC-DSH-0106', 'POST /api/learning/sections/[id]/progress reports a missing section', async ({ s }) => {
            st(await fx.beacon(s.u.cookie, 999999999, { watchedDelta: 1 }), 404, 'SECTION_NOT_FOUND');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 `SECTION_NOT_FOUND`.' }),

        t('TC-DSH-0107', 'Credited time is capped by the server clock (a client cannot claim 3600 s at once)', async ({ s }) => {
            const r = await fx.beacon(s.u.cookie, s.c.sectionId, { watchedDelta: 3600 });
            st(r, 200);
            ok(r.data.section.watchedSeconds < 30, `watchedSeconds ${r.data.section.watchedSeconds} must not exceed elapsed wall clock`);
            eq(r.data.section.completed, false, 'not completed'); eq(r.data.course.completed, false, 'course not completed');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 200 with `section.watchedSeconds` below 30 and `completed:false` (time credit ≤ server wall clock).' }),

        t('TC-DSH-0108', 'A document section completes after 30 s of credited time and the course completes with it', async ({ s }) => {
            const r = await s.reader.finish(31);
            st(r, 200);
            eq(r.data.section.completed, true, 'section completed'); eq(r.data.course.completed, true, 'course completed');
            eq(r.data.course.progressPercent, 100, 'course progress');
            const row = await one('SELECT status, progress_percent p, completed_at c FROM enrollments WHERE id=?', [s.enrollmentId]);
            eq(row.status, 'completed', 'db status'); ok(row.c, 'completed_at set');
        }, { role: 'Learner', type: 'state transition', data: 'one document section; beacons ≥ 31 s apart', expected: 'HTTP 200 `section.completed:true`, `course.completed:true`, progress 100; enrolment status `completed` with completed_at.' }),

        t('TC-DSH-0109', 'Course completion issues the course certificate automatically', async ({ s }) => {
            const cert = await one('SELECT c.status, c.verify_code v FROM certificates c WHERE c.enrollment_id=?', [s.enrollmentId]);
            ok(cert, 'certificate row'); eq(cert.status, 'issued', 'status'); ok(/^cert_/.test(cert.v) || cert.v.length >= 8, 'verify code');
            const list = await req('/api/certificates', { cookie: s.u.cookie });
            st(list, 200);
            ok(JSON.stringify(list.data).includes(cert.v), 'certificate listed for the learner');
        }, { role: 'Learner', type: 'state transition', bug: 'P7-BUG-004', data: 'QA course + round authored with certificate:"issue", autoApproveCertificate:true', expected: 'An `issued` certificate row exists for the enrolment and `GET /api/certificates` lists its verify code.' }),

        t('TC-DSH-0110', 'POST /api/learning/sections/[id]/progress outside the learning window is refused', async () => {
            const c = await fx.course();
            const sec = await fx.section(c.id);
            const r0 = await fx.round(c.id, { regStart: -2, regEnd: 5, learnStart: 3, learnEnd: 30 });
            const v = await fx.learner('lw');
            st(await fx.enrol(v.cookie, c.id, r0.id), 200);
            st(await fx.beacon(v.cookie, sec.id, { watchedDelta: 1 }), 403, 'LEARN_WINDOW_NOT_STARTED');
        }, { role: 'Learner', type: 'boundary', data: 'QA round whose learning starts in 3 days', expected: 'HTTP 403 `LEARN_WINDOW_NOT_STARTED`.' }),

        t('TC-DSH-0111', 'POST /api/learning/sections/[id]/progress rate-limits the 21st beacon in a minute', async () => {
            const c = await fx.certCourse();
            const v = await fx.learner('br');
            st(await fx.enrol(v.cookie, c.courseId, c.roundId), 200);
            let last; for (let i = 0; i < 21; i += 1) last = await fx.beacon(v.cookie, c.sectionId, { watchedDelta: 0 });
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Learner', type: 'boundary', data: '21 beacons from one learner (limit 20 per minute)', expected: 'The 21st beacon is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`.' }),
    ],
};
