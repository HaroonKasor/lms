// Server-only: may the signed-in learner open the quiz / questionnaire of
// this course? Never import this file from a client component.
//
// Read through the documented route handlers, called in-process with the
// viewer's own cookie (same pattern as player/data.js):
//   GET /api/courses/[id]               → the course exists and is visible (via loadCourse)
//   GET /api/enrollments?courseId=[id]  → the viewer's enrolment in THIS course
// The quiz and questionnaire APIs check enrolment again on every call; this
// only decides between the page, a 404 and a redirect before anything renders.

import { loadCourse } from '@/components/course-detail/data';
import { cookieHeader, internalRequest, readJson } from '@/components/my-courses/data';
import { GET as getEnrollmentsRoute } from '@/app/api/enrollments/route';

// Display statuses from /api/enrollments. PENDING (awaiting approval) and
// CANCELLED are not enrolled; FAILED keeps access so results stay visible.
const ACTIVE = new Set(['APPROVED', 'LEARNING', 'COMPLETED', 'FAILED', 'ENROLLED', 'IN_PROGRESS']);

/** The viewer's enrolment state for one course: 'yes' | 'no' | 'unauthenticated' | 'error'. */
export async function enrolmentState(courseId, cookie) {
    const response = await getEnrollmentsRoute(internalRequest(`/api/enrollments?courseId=${courseId}`, cookie));
    if (response.status === 401) return 'unauthenticated';
    if (response.status === 403) return 'no';
    if (!response.ok) return 'error';
    const list = await readJson(response);
    const row = Array.isArray(list) ? list.find((item) => Number(item?.courseId) === courseId) : null;
    return row && ACTIVE.has(String(row.status || '').trim().toUpperCase()) ? 'yes' : 'no';
}

/**
 * { status: 'ok', course: { id, title } } | { status: 'notFound' | 'notEnrolled' | 'unauthenticated' | 'error' }
 * Call after requireLearner, so a visitor never reaches it.
 */
export async function loadCourseAccess(courseId) {
    const courseResult = await loadCourse(courseId);
    if (courseResult.status === 'notFound') return { status: 'notFound' };
    if (courseResult.status !== 'ok') return { status: 'error' };
    try {
        const enrolled = await enrolmentState(courseId, await cookieHeader());
        if (enrolled === 'unauthenticated') return { status: 'unauthenticated' };
        if (enrolled === 'error') return { status: 'error' };
        if (enrolled === 'no') return { status: 'notEnrolled' };
    } catch (error) {
        console.error('[course-access] enrolment check failed', { courseId, name: error?.name, code: error?.code });
        return { status: 'error' };
    }
    const course = courseResult.course;
    return { status: 'ok', course: { id: Number(course.id), title: String(course.title || '').slice(0, 200) } };
}

/** `?quiz=12` → 12; anything else → null. */
export function parseQuizParam(raw) {
    const text = Array.isArray(raw) ? raw[0] : raw;
    if (typeof text !== 'string' || !/^\d{1,10}$/.test(text)) return null;
    const id = Number(text);
    return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}
