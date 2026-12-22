// apiFetch wrappers for rounds, round learners, QR and result reset
// (docs/specs/course-authoring.md; route files under api/admin/courses/[id]/rounds).
// Every call resolves to { ok, status, data, error } and never throws.

import { apiFetch } from '@/lib/client/apiFetch';

const enc = encodeURIComponent;
const base = (courseId) => `/api/admin/courses/${enc(courseId)}/rounds`;

export const ROUND_ROUTES = {
    list: (courseId) => `/admin-dashboard/learn/course/${enc(courseId)}/rounds`,
    create: (courseId) => `/admin-dashboard/learn/course/${enc(courseId)}/rounds?new=1`,
    edit: (courseId, roundId) => `/admin-dashboard/learn/course/${enc(courseId)}/rounds?edit=${enc(roundId)}`,
    learners: (courseId, roundId) => `/admin-dashboard/learn/course/${enc(courseId)}/rounds?learners=${enc(roundId)}`,
    courses: '/admin-dashboard/learn/course',
};

export const getCourse = (courseId) => apiFetch(`/api/admin/courses/${enc(courseId)}`);
export const listRounds = (courseId) => apiFetch(base(courseId));
export const getRound = (courseId, roundId) => apiFetch(`${base(courseId)}/${enc(roundId)}`);
export const createRound = (courseId, body) => apiFetch(base(courseId), { method: 'POST', body });
export const updateRound = (courseId, roundId, body) => apiFetch(`${base(courseId)}/${enc(roundId)}`, { method: 'PATCH', body });
export const deleteRound = (courseId, roundId) => apiFetch(`${base(courseId)}/${enc(roundId)}`, { method: 'DELETE' });
/** One page of a round's learners; `q` (name / username) and `status` filter on the server. */
export function listLearnersPage(courseId, roundId, page, pageSize = 100, { q = '', status = '' } = {}) {
    const p = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) p.set('q', q.slice(0, 100));
    if (status) p.set('status', status);
    return apiFetch(`${base(courseId)}/${enc(roundId)}/learners?${p}`);
}
/** The round's current link; `regenerate` makes a new one and every older link stops working. */
export const mintQr = (courseId, roundId, { regenerate = false } = {}) =>
    apiFetch(`${base(courseId)}/${enc(roundId)}/qr`, { method: 'POST', body: regenerate ? { regenerate: true } : undefined });
export const resetResult = (courseId, roundId, enrollmentId, examSetId) =>
    apiFetch(`${base(courseId)}/${enc(roundId)}/results/reset`, { method: 'POST', body: { confirm: true, enrollmentId, examSetId } });

/**
 * Approve / reject / suspend / restore up to 200 enrolments. Admins: any; the
 * course's instructor: approve or reject pending requests. `reason` (≤ 500)
 * is stored and shown to the learner.
 */
export const setEnrollmentStatus = (ids, status, reason) =>
    apiFetch('/api/admin/enrollments/status', { method: 'PATCH', body: reason ? { ids, status, reason } : { ids, status } });
/** People who can be enrolled in a course, with their groups and enrolment state (no emails). */
export function listEnrolmentCandidates(courseId, { q = '', groupId = '', state = '', page = 1, pageSize = 25 } = {}) {
    const p = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) p.set('q', q.slice(0, 100));
    if (groupId) p.set('groupId', String(groupId));
    if (state) p.set('state', state);
    return apiFetch(`/api/admin/courses/${enc(courseId)}/enrolment-candidates?${p}`);
}
/** Round batch: { courseId, cohortId, userKeys, dryRun } → { dryRun, total, summary, rows }. */
export const batchEnrolRound = (body) => apiFetch('/api/enrollments/batch', { method: 'POST', body });
/** Bank-backed exam sets the caller may bind (scoped by the API). */
export const listExamSets = () => apiFetch('/api/admin/question-bank/exam-sets');
/** Admin, or the learner: cancels one enrolment and clears its progress. */
export const cancelEnrollment = (id) => apiFetch(`/api/enrollments/${enc(id)}/cancel`, { method: 'POST' });
/**
 * Enrolment work table page: GET /api/enrollments?scope=all → { items, page, pageSize, total }.
 * `status` is a database status (pending, enrolled …); the API caps pageSize at 100.
 * Instructors get only their own courses' rows (the API scopes them).
 */
export function listEnrollmentsPage({ courseId = '', roundId = '', status = '', q = '', page = 1, pageSize = 25 } = {}) {
    const p = new URLSearchParams({ scope: 'all', page: String(page), pageSize: String(Math.min(100, pageSize)) });
    if (courseId) p.set('courseId', String(courseId));
    if (roundId) p.set('roundId', String(roundId));
    if (status) p.set('status', status);
    if (q.trim()) p.set('q', q.trim().slice(0, 100));
    return apiFetch(`/api/enrollments?${p}`);
}

const MAX_ENROLMENT_PAGES = 10;

/** Every enrolment of a course (up to 10 × 100) with the legacy upper-case status (PENDING, REJECTED …). */
export async function listCourseEnrollments(courseId) {
    const first = await listEnrollmentsPage({ courseId, pageSize: 100 });
    if (!first.ok) return first;
    const items = [...(first.data?.items || [])];
    const pages = Math.min(MAX_ENROLMENT_PAGES, Math.ceil(Number(first.data?.total || 0) / 100));
    for (let page = 2; page <= pages; page += 1) {
        const next = await listEnrollmentsPage({ courseId, page, pageSize: 100 });
        if (!next.ok) return next;
        items.push(...(next.data?.items || []));
    }
    return { ok: true, status: 200, data: items };
}
export const listGroups = () => apiFetch('/api/groups');
export const listCourseQuizzes = (courseId) => apiFetch(`/api/quizzes?courseId=${enc(courseId)}`);

export const MAX_LEARNER_PAGES = 5;

/** All learners of a round, up to MAX_LEARNER_PAGES × 100 (the API pages at most 100). */
export async function listAllLearners(courseId, roundId) {
    const first = await listLearnersPage(courseId, roundId, 1);
    if (!first.ok) return first;
    const total = Number(first.data?.total || 0);
    const pages = Math.min(MAX_LEARNER_PAGES, Math.ceil(total / 100));
    const learners = [...(first.data?.learners || [])];
    for (let page = 2; page <= pages; page += 1) {
        const next = await listLearnersPage(courseId, roundId, page);
        if (!next.ok) return next;
        learners.push(...(next.data?.learners || []));
    }
    return { ok: true, status: 200, data: { total, learners } };
}

/** Run `task` over items one at a time; bulk work never bursts requests. */
export async function runSequential(items, task) {
    const results = [];
    for (const item of items) {
        results.push({ item, result: await task(item) });
    }
    return results;
}
