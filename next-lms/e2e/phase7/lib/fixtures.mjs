/*
 * Phase 7 throwaway fixtures. Everything is created through the admin API and named
 * qa-p7-<run>-* (users) / QA-P7-<RUN>-* (courses), then removed by cleanup().
 * demo-* accounts and seeded courses 46-54 / 252 are only ever read.
 */
import { req, session, login, errCode, one, sql, RUN, QA_PW, randIp } from './core.mjs';

const created = { users: [], courses: [], cleanups: [], late: [] };
let seq = 0;
const next = () => { seq += 1; return seq; };
export const day = (days) => new Date(Date.now() + days * 864e5).toISOString();
export const TAG = `QA-P7-${RUN.toUpperCase()}`;

/** A verified active user created by the admin API. role: LEARNER | INSTRUCTOR | ADMIN */
export async function user(role = 'LEARNER', { prefix = 'u', password = QA_PW, extra = {} } = {}) {
    const admin = await session('demo-admin');
    const n = next();
    const username = `qa-p7-${RUN}-${prefix}${n}`;
    const email = `${username}@example.test`;
    const r = await req('/api/users', { method: 'POST', cookie: admin, body: { username, email, password, fullName: `คิวเอพีเจ็ด ${prefix}${n}`, role, ...extra } });
    if (r.status !== 200 || !r.data?.user?.id) throw new Error(`user create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 160)}`);
    const u = { id: r.data.user.id, username, email, password, role };
    created.users.push(u);
    return u;
}
/** Log a fixture user in (fresh cookie; fixture users are new so the per-account limit is not a concern). */
export async function cookieOf(u) {
    if (u.cookie) return u.cookie;
    const l = await login(u.username, u.password);
    if (!l.cookie) throw new Error(`fixture login failed ${l.status} ${errCode(l)}`);
    u.cookie = l.cookie;
    return u.cookie;
}
export async function learner(prefix = 'l') { const u = await user('LEARNER', { prefix }); await cookieOf(u); return u; }
export async function instructor(prefix = 'i') { const u = await user('INSTRUCTOR', { prefix }); await cookieOf(u); return u; }

export async function categoryId() {
    return (await one("SELECT id FROM categories WHERE code='DEMO-OFFICE'"))?.id ?? (await one('SELECT id FROM categories ORDER BY id LIMIT 1')).id;
}

/** A complete (publishable) QA course. owner: a cookie (admin by default). */
export async function course(extra = {}, { cookie, instructorIds } = {}) {
    const owner = cookie || await session('demo-admin');
    const n = next();
    const body = {
        courseCode: `${TAG}-C${n}`, title: `${TAG} หลักสูตร ${n}`, titleEn: `${TAG} course ${n}`, categoryId: await categoryId(), type: 'CLASSROOM',
        description: '<p>qa phase 7</p>', instructorIds: instructorIds || [36], status: 'active', visibility: 'public', approval: 'auto', certificate: 'none', ...extra,
    };
    const r = await req('/api/admin/courses', { method: 'POST', cookie: owner, body });
    const id = r.data?.course?.id ?? r.data?.id;
    if (!id) throw new Error(`course create failed ${r.status} ${errCode(r)} ${r.data?.error?.field || ''} ${r.text.slice(0, 160)}`);
    created.courses.push(id);
    return { id, code: body.courseCode, body, response: r };
}

/** A round on a QA course. */
export async function round(courseId, { approval = 'auto', regStart = -2, regEnd = 5, learnStart = -1, learnEnd = 30, maxLearners, cookie, extra = {} } = {}) {
    const owner = cookie || await session('demo-admin');
    const n = next();
    const body = {
        code: `${TAG}-R${n}`, name: `${TAG} round ${n}`, detail: '<p>qa</p>', registrationStart: day(regStart), registrationEnd: day(regEnd),
        learningStart: day(learnStart), learningEnd: day(learnEnd), status: 'active', visibility: 'public', approval, certificate: 'none', ...(maxLearners ? { maxLearners } : {}), ...extra,
    };
    const r = await req(`/api/admin/courses/${courseId}/rounds`, { method: 'POST', cookie: owner, body });
    const id = r.data?.round?.id ?? r.data?.id;
    if (!id) throw new Error(`round create failed ${r.status} ${errCode(r)} ${r.data?.error?.field || ''} ${r.text.slice(0, 160)}`);
    return { id, code: body.code, body, response: r };
}

/** A lesson section on a QA course via POST /api/courses/sections. */
export async function section(courseId, { title, sectionType = 'lesson', isPublic = true, cookie, extra = {} } = {}) {
    const owner = cookie || await session('demo-admin');
    const r = await req('/api/courses/sections', { method: 'POST', cookie: owner, body: { courseId, name: title || `${TAG} lesson ${next()}`, sectionType, status: 'active', isPublic, ...extra } });
    const id = r.data?.section?.id;
    if (!id) throw new Error(`section create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 160)}`);
    return { id: Number(id), response: r };
}

/** Course + one open round, ready for enrolment. */
export async function openCourse(courseExtra = {}, roundOpts = {}) {
    const c = await course(courseExtra);
    const r = await round(c.id, roundOpts);
    return { courseId: c.id, roundId: r.id, course: c, round: r };
}

/** Course with certificate issuing (auto-approved, printable), one document section and an open round. */
export async function certCourse(courseExtra = {}, roundOpts = {}) {
    const cert = { certificate: 'issue', autoApproveCertificate: true, allowPrint: true };
    const c = await course({ ...cert, ...courseExtra });
    const sec = await section(c.id);
    const r = await round(c.id, { ...roundOpts, extra: { ...cert, ...(roundOpts.extra || {}) } });
    return { courseId: c.id, roundId: r.id, sectionId: sec.id };
}
export const beacon = (cookie, sectionId, body) => req(`/api/learning/sections/${sectionId}/progress`, { method: 'POST', cookie, body });
/**
 * Document sections complete after 30 s of credited time, and credit is capped by the
 * server's wall clock since the previous beacon (docs/specs/phase2-learner.md). start()
 * sends the first beacon; finish() waits only for the remainder of that window, then
 * sends the crediting beacon. The wait is the business rule, not a test sleep.
 */
export function documentReader(cookie, sectionId) {
    let t0 = 0;
    return {
        async start() { const r = await beacon(cookie, sectionId, { watchedDelta: 0 }); t0 = Date.now(); return r; },
        async finish(seconds = 32) {
            const wait = t0 + seconds * 1000 - Date.now();
            if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
            return beacon(cookie, sectionId, { watchedDelta: seconds });
        },
    };
}

export async function enrol(cookie, courseId, cohortId) {
    return req('/api/enrollments', { method: 'POST', cookie, body: { courseId, cohortId } });
}

/** The newest admin audit entry matching action/entity/entityId (via GET /api/admin/audit). */
export async function auditEntry({ action, entity, entityId, since = 0 }) {
    const admin = await session('demo-admin');
    const q = new URLSearchParams({ pageSize: '50', ...(action ? { action } : {}), ...(entity ? { entity } : {}) });
    const r = await req(`/api/admin/audit?${q}`, { cookie: admin });
    return (r.data?.items || []).find((x) => (entityId === undefined || Number(x.entityId) === Number(entityId)) && new Date(x.createdAt).getTime() >= since - 2000) || null;
}

/** Register a cleanup step that must run after QA courses are deleted (e.g. media courses they bind). */
export function onLateCleanup(fn) { created.late.push(fn); }

const ytId = () => { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'; let s = ''; for (let i = 0; i < 11; i += 1) s += a[Math.floor(Math.random() * a.length)]; return s; };
/** A YouTube media item (random id) through POST /api/admin/media/items. */
export async function mediaItem({ cookie, title, extra = {} } = {}) {
    const owner = cookie || await session('demo-admin');
    const r = await req('/api/admin/media/items', { method: 'POST', cookie: owner, body: { title: title || `${TAG} clip ${next()}`, youtubeId: ytId(), ...extra } });
    if (r.status !== 201) throw new Error(`media item create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 120)}`);
    onLateCleanup(async (admin) => { await req(`/api/admin/media/items/${r.data.id}`, { method: 'DELETE', cookie: admin }); });
    return r.data;
}
/** A media course with the given items (PUT items), through the admin media API. */
export async function mediaCourse({ cookie, items, extra = {} } = {}) {
    const owner = cookie || await session('demo-admin');
    const its = items || [await mediaItem({ cookie: owner })];
    const r = await req('/api/admin/media/courses', { method: 'POST', cookie: owner, body: { title: `${TAG} media ${next()}`, completionMode: 'ALL_ITEMS', ...extra } });
    if (![200, 201].includes(r.status)) throw new Error(`media course create failed ${r.status} ${errCode(r)} ${r.text.slice(0, 120)}`);
    const id = r.data.id ?? r.data.course?.id;
    onLateCleanup(async (admin) => { await req(`/api/admin/media/courses/${id}`, { method: 'DELETE', cookie: admin }); });
    const p = await req(`/api/admin/media/courses/${id}/items`, { method: 'PUT', cookie: owner, body: { mediaItemIds: its.map((x) => x.id) } });
    if (p.status !== 200) throw new Error(`media items set failed ${p.status} ${errCode(p)} ${p.text.slice(0, 120)}`);
    return { id, items: its, response: r };
}
/** An LMS MEDIA course bound to a fresh media course, with an open round. */
export async function openMediaCourse({ approval = 'auto' } = {}) {
    const mc = await mediaCourse();
    const c = await course({ type: 'MEDIA', mediaCourseId: mc.id });
    const r = await round(c.id, { approval });
    return { courseId: c.id, roundId: r.id, mediaCourseId: mc.id, items: mc.items };
}

/** Register any extra cleanup step (run in reverse order before users/courses). */
export function onCleanup(fn) { created.cleanups.push(fn); }

export async function cleanup({ log = () => {} } = {}) {
    const admin = await session('demo-admin');
    const leftovers = [];
    for (const fn of created.cleanups.reverse()) { try { await fn(admin); } catch (e) { leftovers.push(`cleanup step: ${e.message}`); } }
    created.cleanups = [];
    for (const id of created.courses.reverse()) {
        // Only cancelled enrolments may remain before a course can be deleted.
        const enr = await sql("SELECT e.id FROM enrollments e WHERE e.course_id=? AND e.status<>'cancelled'", [id]);
        // Admins may cancel any enrolment (POST /api/enrollments/:id/cancel); completed ones stay and block deletion.
        for (const e of enr) await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: admin, body: {} });
        let d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: admin });
        if (d.status === 409) {
            // Rejected/suspended/completed qa-p7 enrolments cannot be cancelled through the API.
            // Local teardown only: remove those rows of qa-p7 users in this QA-P7 course, then retry.
            const course = await one('SELECT course_code c FROM courses WHERE id=?', [id]);
            if (course && String(course.c).startsWith('QA-P7-')) {
                await sql("DELETE c FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND (u.username LIKE 'qa-p7-%' OR u.username LIKE 'purged-%')", [id]).catch(() => {});
                await sql("DELETE e FROM enrollments e JOIN users u ON u.id=e.user_id WHERE e.course_id=? AND (u.username LIKE 'qa-p7-%' OR u.username LIKE 'purged-%')", [id]).catch(() => {});
                await sql("DELETE a FROM questionnaire_answers a JOIN questionnaire_responses r ON r.id=a.response_id WHERE r.course_id=?", [id]).catch(() => {});
                await sql('DELETE FROM questionnaire_responses WHERE course_id=?', [id]).catch(() => {});
                d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: admin });
            }
        }
        if (![200, 404].includes(d.status)) leftovers.push(`course ${id}: ${d.status} ${errCode(d)}`);
    }
    created.courses = [];
    for (const fn of created.late.reverse()) { try { await fn(admin); } catch (e) { leftovers.push(`late cleanup: ${e.message}`); } }
    created.late = [];
    for (const u of created.users.reverse()) {
        if ((await one('SELECT purged_at p FROM users WHERE id=?', [u.id]))?.p) continue; // already purged by a test
        const d = await req(`/api/admin/users/${u.id}`, { method: 'DELETE', cookie: admin });
        let p = await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: u.email } });
        // One retry for a transient 500 (seen while the dev server hot-reloads); a repeat failure is reported.
        if (p.status === 500) p = await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: u.email } });
        if (![200, 404].includes(d.status) || p.status !== 200) leftovers.push(`user ${u.id}: delete ${d.status} purge ${p.status} ${errCode(p)}`);
    }
    created.users = [];
    if (leftovers.length) log(`cleanup leftovers: ${leftovers.join('; ')}`);
    return leftovers;
}
export const _created = created;

/** Find leftovers of crashed runs (qa-p7 users not yet purged, QA-P7 courses) and queue them for cleanup(). */
export async function sweepLeftovers() {
    const users = await sql("SELECT id, username, email FROM users WHERE username LIKE 'qa-p7-%' AND purged_at IS NULL");
    const courses = await sql("SELECT id FROM courses WHERE course_code LIKE 'QA-P7-%'");
    created.users.push(...users.map((u) => ({ id: u.id, username: u.username, email: u.email })));
    created.courses.push(...courses.map((c) => c.id));
    return { users: users.length, courses: courses.length };
}
export { randIp };
