import { requireSession } from '@/lib/server/auth';
import { bookJsonError } from '@/lib/books/errors';
import { courseCompanions } from '@/lib/learning/companions';

/**
 * GET /api/courses/:id/companions: the published lesson packages and readable
 * books of a course with the learner's progress (Phase 6 gap 1). Learners need
 * an enrolment the player accepts (403 NOT_ENROLLED / PENDING_APPROVAL /
 * LEARN_WINDOW_* otherwise); admins and the course's instructors preview with
 * `preview: true` and `progress: null`.
 */
export async function GET(request, { params }) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const { id } = await params;
        const courseId = /^\d{1,15}$/.test(String(id)) ? Number(id) : -1;
        return Response.json(await courseCompanions({ session, courseId }));
    } catch (error) {
        return bookJsonError(error);
    }
}
