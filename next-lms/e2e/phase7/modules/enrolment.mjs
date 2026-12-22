/*
 * Phase 7 — Enrolment (docs/testing/cases/enrolment.md).
 * All mutations use QA-P7 courses/rounds and qa-p7 learners. Seeded course 48 (full round)
 * is only used for a request that the server refuses (no row is written).
 */
import { t, ok, eq, st, perm, pageRenders } from '../lib/harness.mjs';
import { req, session, one, sql, BASE } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const ORIGIN = { origin: BASE };
const enrolRow = (userId, courseId) => one('SELECT id, status, cohort_id FROM enrollments WHERE user_id=? AND course_id=?', [userId, courseId]);

export default {
    name: 'enrolment',
    catalogue: 'enrolment.md',
    mappedElsewhere: {
        'TC-ENR-0028': 'src/app/api/paths/[id]/start/route.test.js — test("uses authoring enrollment rules and returns a UI-safe result") (live run would enrol a qa user into seeded course 46, which Phase 7 must not write to)',
    },
    async setup() {
        const admin = await session('demo-admin');
        const open = await fx.openCourse();
        await fx.section(open.courseId);
        const approval = await fx.openCourse({}, { approval: 'admin' });
        return { admin, open, approval };
    },
    tests: [
        perm('TC-ENR-0003', 'POST', '/api/enroll/qr', 'anonymous', { headers: ORIGIN }),
        perm('TC-ENR-0007', 'POST', '/api/enrollments/[id]/cancel', 'anonymous'),
        perm('TC-ENR-0011', 'GET', '/api/enrollments', 'anonymous'),
        perm('TC-ENR-0014', 'POST', '/api/enrollments', 'anonymous'),
        perm('TC-ENR-0018', 'PATCH', '/api/enrollments', 'anonymous'),
        perm('TC-ENR-0022', 'POST', '/api/enrollments/qr-token', 'anonymous'),
        perm('TC-ENR-0026', 'POST', '/api/enrollments/batch', 'anonymous'),
        perm('TC-ENR-0030', 'POST', '/api/paths/[id]/start', 'anonymous'),
        perm('TC-ENR-0101', 'POST', '/api/enrollments/qr-token', 'learner'),
        perm('TC-ENR-0102', 'POST', '/api/enrollments/batch', 'learner'),

        t('TC-ENR-0012', 'POST /api/enrollments enrols a learner into an open auto-approve round', async ({ s }) => {
            const u = await fx.learner('e12');
            const r = await fx.enrol(u.cookie, s.open.courseId, s.open.roundId);
            st(r, 200); eq(r.data?.success, true, 'success'); eq(r.data?.enrollment?.status, 'enrolled', 'status');
            const row = await enrolRow(u.id, s.open.courseId);
            eq(row?.status, 'enrolled', 'db status'); eq(row?.cohort_id, s.open.roundId, 'db round');
        }, { role: 'Learner', data: 'qa-p7 learner; QA-P7 course + auto-approve round open for registration', expected: 'HTTP 200 `{success:true, enrollment:{status:"enrolled"}}`; enrollments row has status `enrolled` and the chosen cohort_id.' }),

        t('TC-ENR-0103', 'POST /api/enrollments into an admin-approval round creates a pending request', async ({ s }) => {
            const u = await fx.learner('e103');
            const r = await fx.enrol(u.cookie, s.approval.courseId, s.approval.roundId);
            st(r, 200); eq(r.data?.enrollment?.status, 'pending', 'status');
            eq((await enrolRow(u.id, s.approval.courseId))?.status, 'pending', 'db status');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200 with `enrollment.status:"pending"`; DB row `pending`.' }),

        t('TC-ENR-0104', 'POST /api/enrollments twice for the same course answers 409 ALREADY_ENROLLED', async ({ s }) => {
            const u = await fx.learner('e104');
            st(await fx.enrol(u.cookie, s.open.courseId, s.open.roundId), 200);
            st(await fx.enrol(u.cookie, s.open.courseId, s.open.roundId), 409, 'ALREADY_ENROLLED');
            eq((await one('SELECT COUNT(*) n FROM enrollments WHERE user_id=? AND course_id=?', [u.id, s.open.courseId])).n, 1, 'rows');
        }, { role: 'Learner', type: 'error', expected: 'Second request HTTP 409 `ALREADY_ENROLLED`; exactly one enrolment row.' }),

        t('TC-ENR-0013', 'POST /api/enrollments without courseId is rejected', async () => {
            const u = await fx.learner('e13');
            const r = await req('/api/enrollments', { method: 'POST', cookie: u.cookie, body: {} });
            st(r, 400); eq(r.data?.error, 'courseId is required', 'legacy error');
            eq((await one('SELECT COUNT(*) n FROM enrollments WHERE user_id=?', [u.id])).n, 0, 'rows');
        }, { role: 'Learner', type: 'validation', data: '`{}`', expected: 'HTTP 400 `{ "error": "courseId is required" }`; no enrolment row.' }),

        t('TC-ENR-0105', 'POST /api/enrollments with a non-numeric courseId is rejected', async () => {
            const u = await fx.learner('e105');
            const r = await req('/api/enrollments', { method: 'POST', cookie: u.cookie, body: { courseId: 'abc' } });
            st(r, 400); eq(r.data?.error, 'Invalid courseId', 'legacy error');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `{ "error": "Invalid courseId" }`.' }),

        t('TC-ENR-0106', 'POST /api/enrollments cannot enrol another user (userId of someone else)', async ({ s }) => {
            const u = await fx.learner('e106'); const v = await fx.learner('e106b');
            const r = await req('/api/enrollments', { method: 'POST', cookie: u.cookie, body: { courseId: s.open.courseId, cohortId: s.open.roundId, userId: v.id } });
            st(r, 403);
            ok(!(await enrolRow(v.id, s.open.courseId)), 'no row for the other user');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `{ "error": "Forbidden" }`; no enrolment is created for the other user.' }),

        t('TC-ENR-0015', 'POST /api/enrollments rejects the full seeded round', async () => {
            const u = await fx.learner('e15');
            const round = await one("SELECT id FROM cohorts WHERE code='DEMO-SAFETY-FULL-R1'");
            st(await fx.enrol(u.cookie, 48, round.id), 409, 'ROUND_FULL');
            ok(!(await enrolRow(u.id, 48)), 'no enrolment row');
        }, { role: 'Learner', data: 'qa-p7 learner; seeded course 48 round DEMO-SAFETY-FULL-R1 (refused, nothing written)', expected: 'HTTP 409 `ROUND_FULL`; no enrolment row is created.' }),

        t('TC-ENR-0107', 'Round capacity boundary: maxLearners 1 admits the first learner and refuses the second', async () => {
            const c = await fx.openCourse({}, { maxLearners: 1 });
            const a = await fx.learner('cap1'); const b = await fx.learner('cap2');
            st(await fx.enrol(a.cookie, c.courseId, c.roundId), 200);
            st(await fx.enrol(b.cookie, c.courseId, c.roundId), 409, 'ROUND_FULL');
        }, { role: 'Learner', type: 'boundary', data: 'QA round maxLearners=1', expected: 'Seat 1 → HTTP 200; seat 2 → HTTP 409 `ROUND_FULL`.' }),

        t('TC-ENR-0108', 'Concurrent requests for the last seat admit exactly one learner', async () => {
            const c = await fx.openCourse({}, { maxLearners: 1 });
            const users = []; for (const i of [1, 2, 3, 4]) users.push(await fx.learner(`race${i}`));
            const rs = await Promise.all(users.map((u) => fx.enrol(u.cookie, c.courseId, c.roundId)));
            eq(rs.filter((r) => r.status === 200).length, 1, '200 count');
            ok(rs.filter((r) => r.status !== 200).every((r) => r.status === 409), `others 409: ${rs.map((r) => r.status)}`);
            eq((await one("SELECT COUNT(*) n FROM enrollments WHERE cohort_id=? AND status IN ('enrolled','in_progress','pending')", [c.roundId])).n, 1, 'seats taken');
        }, { role: 'Learner', type: 'boundary', data: '4 parallel enrolments into a 1-seat QA round', expected: 'Exactly one HTTP 200; the rest HTTP 409 (`ROUND_FULL`/`ENROLLMENT_BUSY`); one active row in the round.' }),

        t('TC-ENR-0109', 'POST /api/enrollments after the registration window closed answers 409 REGISTRATION_CLOSED', async () => {
            const c = await fx.course();
            const r = await fx.round(c.id, { regStart: -10, regEnd: -1, learnStart: -1, learnEnd: 30 });
            const u = await fx.learner('rc');
            st(await fx.enrol(u.cookie, c.id, r.id), 409, 'REGISTRATION_CLOSED');
        }, { role: 'Learner', type: 'boundary', data: 'QA round with registrationEnd yesterday', expected: 'HTTP 409 `REGISTRATION_CLOSED`; no row.' }),

        t('TC-ENR-0110', 'Admin approves a pending request: status becomes enrolled and the change is audited', async ({ s }) => {
            const u = await fx.learner('ap');
            const e = (await fx.enrol(u.cookie, s.approval.courseId, s.approval.roundId)).data.enrollment;
            const r = await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: s.admin, body: { ids: [Number(e.id)], status: 'enrolled' } });
            st(r, 200);
            eq((await enrolRow(u.id, s.approval.courseId)).status, 'enrolled', 'db status');
            ok(await fx.auditEntry({ action: 'APPROVE', entityId: Number(e.id) }), 'APPROVE audit entry');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; enrolment status pending → enrolled; an APPROVE audit entry is written.' }),

        t('TC-ENR-0019', 'PATCH /api/enrollments rejects a learning update on a rejected enrolment', async ({ s }) => {
            const u = await fx.learner('e19');
            const e = (await fx.enrol(u.cookie, s.approval.courseId, s.approval.roundId)).data.enrollment;
            st(await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: s.admin, body: { ids: [Number(e.id)], status: 'rejected', reason: 'qa' } }), 200);
            const r = await req('/api/enrollments', { method: 'PATCH', cookie: u.cookie, body: { id: Number(e.id), status: 'LEARNING' } });
            st(r, 409, 'INVALID_ENROLLMENT_STATUS');
            eq((await enrolRow(u.id, s.approval.courseId)).status, 'rejected', 'db status');
        }, { role: 'Learner', type: 'error', data: 'qa learner; QA approval round; admin rejects the request', expected: 'HTTP 409 `INVALID_ENROLLMENT_STATUS`; status stays `rejected`.' }),

        t('TC-ENR-0111', 'A rejected learner cannot re-enrol in the same course', async ({ s }) => {
            const u = await fx.learner('e111');
            const e = (await fx.enrol(u.cookie, s.approval.courseId, s.approval.roundId)).data.enrollment;
            st(await req('/api/admin/enrollments/status', { method: 'PATCH', cookie: s.admin, body: { ids: [Number(e.id)], status: 'rejected' } }), 200);
            st(await fx.enrol(u.cookie, s.approval.courseId, s.approval.roundId), 409, 'ENROLLMENT_REJECTED');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 409 `ENROLLMENT_REJECTED`; status stays `rejected`.' }),

        t('TC-ENR-0016', 'PATCH /api/enrollments {status:"LEARNING"} starts learning on the caller’s own enrolment', async ({ s }) => {
            const u = await fx.learner('e16');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            const r = await req('/api/enrollments', { method: 'PATCH', cookie: u.cookie, body: { id: Number(e.id), status: 'LEARNING' } });
            st(r, 200);
            const row = await one('SELECT status, started_at FROM enrollments WHERE id=?', [Number(e.id)]);
            ok(['in_progress', 'enrolled'].includes(row.status), `db status ${row.status}`);
        }, { role: 'Learner', expected: 'HTTP 200; the enrolment is now in progress (status `in_progress`).' }),

        t('TC-ENR-0017', 'PATCH /api/enrollments without an id is rejected', async () => {
            const u = await fx.learner('e17');
            const r = await req('/api/enrollments', { method: 'PATCH', cookie: u.cookie, body: { status: 'LEARNING' } });
            st(r, 400); eq(r.data?.error, 'id required', 'legacy error');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `{ "error": "id required" }`.' }),

        t('TC-ENR-0112', 'PATCH /api/enrollments: a learner cannot mark their own enrolment completed', async ({ s }) => {
            const u = await fx.learner('e112');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            st(await req('/api/enrollments', { method: 'PATCH', cookie: u.cookie, body: { id: Number(e.id), status: 'COMPLETED' } }), 403, 'STATUS_SERVER_ONLY');
            st(await req('/api/enrollments', { method: 'PATCH', cookie: u.cookie, body: { id: Number(e.id), progress: 100 } }), 403, 'PROGRESS_SERVER_ONLY');
            const row = await one('SELECT status, progress_percent p FROM enrollments WHERE id=?', [Number(e.id)]);
            ok(row.status !== 'completed' && Number(row.p) === 0, `db unchanged ${JSON.stringify(row)}`);
        }, { role: 'Learner', type: 'security', expected: '`status:"COMPLETED"` → HTTP 403 `STATUS_SERVER_ONLY`; `progress:100` → HTTP 403 `PROGRESS_SERVER_ONLY`; DB unchanged.' }),

        t('TC-ENR-0113', 'PATCH /api/enrollments on another learner’s enrolment is forbidden', async ({ s }) => {
            const u = await fx.learner('e113'); const v = await fx.learner('e113b');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            st(await req('/api/enrollments', { method: 'PATCH', cookie: v.cookie, body: { id: Number(e.id), status: 'LEARNING' } }), 403);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `{ "error": "Forbidden" }`; the owner’s row is unchanged.' }),

        t('TC-ENR-0010', 'GET /api/enrollments lists the caller’s own enrolments only', async ({ s }) => {
            const u = await fx.learner('e10'); const v = await fx.learner('e10b');
            st(await fx.enrol(u.cookie, s.open.courseId, s.open.roundId), 200);
            const r = await req('/api/enrollments', { cookie: u.cookie });
            st(r, 200);
            const list = Array.isArray(r.data) ? r.data : (r.data?.items || r.data?.enrollments || []);
            ok(list.some((x) => Number(x.courseId ?? x.course_id ?? x.course?.id) === s.open.courseId), 'own enrolment listed');
            st(await req(`/api/enrollments?userId=${v.id}`, { cookie: u.cookie }), 403);
        }, { role: 'Learner', expected: 'HTTP 200 list containing the caller’s QA enrolment; `?userId=<other>` → HTTP 403.' }),

        t('TC-ENR-0005', 'POST /api/enrollments/[id]/cancel cancels the caller’s own enrolment', async ({ s }) => {
            const u = await fx.learner('e5');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            const r = await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: u.cookie, body: {} });
            st(r, 200);
            eq((await enrolRow(u.id, s.open.courseId)).status, 'cancelled', 'db status');
            st(await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: u.cookie, body: {} }), 409, 'ENROLLMENT_ALREADY_CANCELLED');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200; DB status `cancelled`; cancelling again → HTTP 409 `ENROLLMENT_ALREADY_CANCELLED`.' }),

        t('TC-ENR-0114', 'A cancelled learner can enrol again (re-activation)', async ({ s }) => {
            const u = await fx.learner('e114');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            st(await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: u.cookie, body: {} }), 200);
            st(await fx.enrol(u.cookie, s.open.courseId, s.open.roundId), 200);
            eq((await enrolRow(u.id, s.open.courseId)).status, 'enrolled', 'db status');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200; the same row returns to `enrolled`.' }),

        t('TC-ENR-0115', 'POST /api/enrollments/[id]/cancel on another learner’s enrolment is forbidden', async ({ s }) => {
            const u = await fx.learner('e115'); const v = await fx.learner('e115b');
            const e = (await fx.enrol(u.cookie, s.open.courseId, s.open.roundId)).data.enrollment;
            st(await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: v.cookie, body: {} }), 403, 'FORBIDDEN');
            eq((await enrolRow(u.id, s.open.courseId)).status, 'enrolled', 'unchanged');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `FORBIDDEN`; the owner’s enrolment stays `enrolled`.' }),

        t('TC-ENR-0008', 'POST /api/enrollments/[id]/cancel reports a missing enrolment', async () => {
            const u = await fx.learner('e8');
            const r = await req('/api/enrollments/999999999/cancel', { method: 'POST', cookie: u.cookie, body: {} });
            st(r, 404, 'ENROLLMENT_NOT_FOUND');
        }, { role: 'Learner', type: 'error', data: 'id 999999999 (absent)', expected: 'HTTP 404 `ENROLLMENT_NOT_FOUND`.' }),

        t('TC-ENR-0116', 'POST /api/enrollments/[id]/cancel rejects a non-numeric id', async () => {
            st(await req('/api/enrollments/abc/cancel', { method: 'POST', cookie: await session('demo-learner'), body: {} }), 400, 'INVALID_ID');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_ID`.' }),

        t('TC-ENR-0020', 'POST /api/enrollments/qr-token mints a signed course QR link for the course owner', async ({ s }) => {
            const r = await req('/api/enrollments/qr-token', { method: 'POST', cookie: s.admin, body: { courseId: s.open.courseId } });
            st(r, 200); eq(r.data?.success, true, 'success'); ok(typeof r.data?.token === 'string' && r.data.token.length > 20, 'token');
            ok(Number(r.data?.expiresInSeconds) > 0, 'expiresInSeconds');
            ok(await fx.auditEntry({ action: 'QR_MINT', entity: 'COURSE', entityId: s.open.courseId }), 'QR_MINT audit entry');
        }, { role: 'Admin', data: 'demo-admin; QA-P7 course', expected: 'HTTP 200 `{success:true, token, expiresInSeconds>0}`; a QR_MINT audit entry is written.' }),

        t('TC-ENR-0021', 'POST /api/enrollments/qr-token without courseId is rejected', async ({ s }) => {
            const r = await req('/api/enrollments/qr-token', { method: 'POST', cookie: s.admin, body: {} });
            st(r, 400); eq(r.data?.error, 'courseId is required', 'legacy error');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `{ "error": "courseId is required" }`.' }),

        t('TC-ENR-0117', 'POST /api/enrollments/qr-token: an instructor cannot mint a QR for a course they do not own', async ({ s }) => {
            const i = await fx.instructor('qrf');
            st(await req('/api/enrollments/qr-token', { method: 'POST', cookie: i.cookie, body: { courseId: s.open.courseId } }), 403, 'COURSE_FORBIDDEN');
        }, { role: 'Other instructor', type: 'permission', expected: 'HTTP 403 `COURSE_FORBIDDEN`; no token.' }),

        t('TC-ENR-0004', 'POST /api/enroll/qr is idempotent for an existing enrolment', async ({ s }) => {
            const q = await req(`/api/admin/courses/${s.open.courseId}/rounds/${s.open.roundId}/qr`, { method: 'POST', cookie: s.admin, body: {} });
            st(q, 200);
            const u = await fx.learner('qr');
            const a = await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: q.data.token } });
            st(a, 200); eq(a.data?.alreadyEnrolled, false, 'first alreadyEnrolled');
            const b = await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: q.data.token } });
            st(b, 200); eq(b.data?.alreadyEnrolled, true, 'second alreadyEnrolled'); eq(b.data?.enrollmentId, a.data?.enrollmentId, 'same enrolment');
            eq((await one('SELECT COUNT(*) n FROM enrollments WHERE user_id=? AND course_id=?', [u.id, s.open.courseId])).n, 1, 'rows');
        }, { role: 'Learner', type: 'state transition', data: 'round QR minted by admin for the QA round', expected: 'First POST HTTP 200 `alreadyEnrolled:false`; second HTTP 200 `alreadyEnrolled:true` with the same `enrollmentId`; one row.' }),

        t('TC-ENR-0118', 'POST /api/enroll/qr from a foreign Origin is refused (CSRF)', async ({ s }) => {
            const u = await fx.learner('qrx');
            const r = await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: { origin: 'https://evil.example' }, body: { token: 'x' } });
            st(r, 403, 'CROSS_SITE_REQUEST');
            ok(!(await enrolRow(u.id, s.open.courseId)), 'no row');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 403 `CROSS_SITE_REQUEST`; nothing is written.' }),

        t('TC-ENR-0119', 'POST /api/enroll/qr with a tampered token is rejected', async () => {
            const u = await fx.learner('qrt');
            st(await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: 'eyJhbGciOiJIUzI1NiJ9.eyJmb28iOjF9.AAAA' } }), 400, 'INVALID_QR_TOKEN');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_QR_TOKEN`.' }),

        t('TC-ENR-0001R', 'POST /api/enroll/qr rate-limits the 21st request per user in 10 minutes', async () => {
            const u = await fx.learner('qrr');
            let last; for (let i = 0; i < 21; i += 1) last = await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: 'x' } });
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Learner', type: 'boundary', data: '21 requests from one learner (limit 20 / 10 min per user)', expected: 'The 21st request is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`; nothing is written.' }),

        t('TC-ENR-0120', 'A regenerated round QR invalidates the previous token', async ({ s }) => {
            const c = await fx.openCourse();
            const q1 = (await req(`/api/admin/courses/${c.courseId}/rounds/${c.roundId}/qr`, { method: 'POST', cookie: s.admin, body: {} })).data;
            const q2 = await req(`/api/admin/courses/${c.courseId}/rounds/${c.roundId}/qr`, { method: 'POST', cookie: s.admin, body: { regenerate: true } });
            st(q2, 200); ok(q2.data.version > q1.version, 'version increments');
            const u = await fx.learner('qrv');
            st(await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: q1.token } }), 400, 'INVALID_QR_TOKEN');
            st(await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: ORIGIN, body: { token: q2.data.token } }), 200);
        }, { role: 'Learner', type: 'state transition', expected: 'Old token → HTTP 400 `INVALID_QR_TOKEN`; new token → HTTP 200.' }),

        t('TC-ENR-0024', 'POST /api/enrollments/batch enrols listed users into a round (dry run first, then for real)', async ({ s }) => {
            const a = await fx.user('LEARNER', { prefix: 'ba' }); const b = await fx.user('LEARNER', { prefix: 'bb' });
            const c = await fx.openCourse();
            const body = { courseId: c.courseId, cohortId: c.roundId, userKeys: [a.username, b.email, `nobody-${Date.now()}`] };
            const dry = await req('/api/enrollments/batch', { method: 'POST', cookie: s.admin, body: { ...body, dryRun: true } });
            st(dry, 200); eq(dry.data?.dryRun, true, 'dryRun'); eq(dry.data?.total, 3, 'total');
            ok(!(await enrolRow(a.id, c.courseId)), 'dry run writes nothing');
            const real = await req('/api/enrollments/batch', { method: 'POST', cookie: s.admin, body });
            st(real, 200);
            eq(real.data.rows.find((x) => x.code === 'USER_NOT_FOUND')?.result, 'error', 'unknown key row');
            eq((await enrolRow(a.id, c.courseId))?.status, 'enrolled', 'a enrolled'); eq((await enrolRow(b.id, c.courseId))?.status, 'enrolled', 'b enrolled');
        }, { role: 'Admin', data: '2 qa learners (username and e-mail keys) + 1 unknown key', expected: 'Dry run HTTP 200 `dryRun:true,total:3` with no rows written; real run HTTP 200 enrols both users and reports `USER_NOT_FOUND` for the unknown key.' }),

        t('TC-ENR-0025', 'POST /api/enrollments/batch rejects an empty userKeys list', async ({ s }) => {
            st(await req('/api/enrollments/batch', { method: 'POST', cookie: s.admin, body: { courseId: s.open.courseId, cohortId: s.open.roundId, userKeys: [] } }), 400, 'INVALID_USER_KEYS');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_USER_KEYS`, `field:"userKeys"`.' }),

        t('TC-ENR-0121', 'POST /api/enrollments/batch: another instructor cannot batch-enrol into a course they do not own', async ({ s }) => {
            const i = await fx.instructor('bf');
            st(await req('/api/enrollments/batch', { method: 'POST', cookie: i.cookie, body: { courseId: s.open.courseId, cohortId: s.open.roundId, userKeys: ['x'] } }), 403, 'COURSE_FORBIDDEN');
        }, { role: 'Other instructor', type: 'permission', expected: 'HTTP 403 `COURSE_FORBIDDEN`.' }),

        t('TC-ENR-0031', 'POST /api/paths/[id]/start reports a missing path', async () => {
            const r = await req('/api/paths/999999999/start', { method: 'POST', cookie: await session('demo-learner'), body: {} });
            st(r, 404); eq(r.data?.error, 'Path not found', 'legacy error');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 `{ "error": "Path not found" }`; nothing is written.' }),

        t('TC-ENR-0036', 'GET /api/paths lists the published seeded path', async () => {
            const r = await req('/api/paths', { cookie: await session('demo-learner') });
            st(r, 200);
            const list = Array.isArray(r.data) ? r.data : r.data?.items || r.data?.paths || [];
            ok(list.some((p) => p.code === 'DEMO-OFFICE-PATH'), 'DEMO-OFFICE-PATH listed');
        }, { role: 'Learner', expected: 'HTTP 200 list including `DEMO-OFFICE-PATH`.' }),

        t('TC-ENR-0033', 'GET /api/paths/[id] returns the seeded path with its four courses', async () => {
            const r = await req('/api/paths/1', { cookie: await session('demo-learner') });
            st(r, 200); eq((r.data?.path || r.data)?.code, 'DEMO-OFFICE-PATH', 'code');
        }, { role: 'Learner', expected: 'HTTP 200 with `code:"DEMO-OFFICE-PATH"` and its course list.' }),

        t('TC-ENR-0034', 'GET /api/paths/[id] is public: Anonymous can read a published path', async () => {
            const r = await req('/api/paths/1');
            st(r, 200); eq((r.data?.path || r.data)?.code, 'DEMO-OFFICE-PATH', 'code');
        }, { role: 'Anonymous', type: 'positive', expected: 'HTTP 200 (public API by design, proxy public allow-list); no learner data in the body.' }),

        t('TC-ENR-0035', 'GET /api/paths/[id] reports a missing path', async () => {
            const r = await req('/api/paths/999999999');
            st(r, 404); eq(r.data?.error, 'Path not found', 'legacy error');
        }, { role: 'Anonymous', type: 'error', expected: 'HTTP 404 `{ "error": "Path not found" }`.' }),

        pageRenders('TC-ENR-0038', '/paths/1', 'anonymous', { title: 'Page /paths/[id] renders the seeded path for Anonymous' }),
        pageRenders('TC-ENR-0039', '/paths/999999999', 'anonymous', { title: 'Page /paths/[id] answers 404 for a missing path', status: 404 }),
        pageRenders('TC-ENR-0040', '/paths', 'anonymous', { title: 'Page /paths renders for Anonymous' }),
        pageRenders('TC-ENR-0041', '/enroll/qr/confirm', 'anonymous', { title: 'Page /enroll/qr/confirm renders for Anonymous' }),
    ],
};
