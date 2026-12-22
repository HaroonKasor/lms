import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { authoringError } from '@/lib/course-authoring/rules';
import { resetRoundExamResult } from '@/lib/course-authoring/service';
import { authoringRequest, managedCourse, respondAuthoringError } from '@/lib/course-authoring/route-utils';

const ID = /^\d{1,15}$/;
const positiveId = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

/**
 * Resets a confirmed EXAM, pre-test, or post-test attempt and records the action.
 * Scope chain (4c HIGH IDOR): course in the caller's scope (instructors: own
 * courses) → round of that course → enrolment in that round, course and
 * organization → exam set configured on that round or course. Anything else
 * is 404, so another course's enrolments and exam sets cannot be touched.
 */
export async function POST(request, { params }) {
    try {
        const context = await authoringRequest(request, { body: true });
        if (context.response) return context.response;
        if (context.body.confirm !== true) {
            throw authoringError('CONFIRMATION_REQUIRED', 'Set confirm to true to reset a result.', 'confirm');
        }
        const { id, roundId } = await params;
        if (!ID.test(String(id || ''))) throw authoringError('COURSE_NOT_FOUND', 'Course not found.');
        if (!ID.test(String(roundId || ''))) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');
        const course = await managedCourse(id, context.organizationId, context.session);
        if (course.authoringType !== 'EXAM') throw authoringError('NOT_EXAM_COURSE', 'Only EXAM courses support result reset.');
        const round = await prisma.cohorts.findFirst({ where: { id: Number(roundId), course_id: course.id } });
        if (!round) throw authoringError('ROUND_NOT_FOUND', 'Round not found.');

        const enrollmentId = typeof context.body.enrollmentId === 'number' ? positiveId(context.body.enrollmentId) : null;
        if (!enrollmentId) throw authoringError('INVALID_RESULT', 'A valid enrollment is required.', 'enrollmentId');
        const enrollment = await prisma.enrollment.findFirst({
            where: { id: enrollmentId, courseId: course.id, cohort_id: round.id, organization_id: context.organizationId },
            select: { id: true, userId: true },
        });
        if (!enrollment) throw authoringError('ENROLLMENT_NOT_FOUND', 'Enrollment not found in this round.', 'enrollmentId');

        const configured = new Set(
            [round.examConfig?.examSetId, course.preTestConfig?.examSetId, course.postTestConfig?.examSetId]
                .map(positiveId)
                .filter(Boolean),
        );
        const requested = context.body.examSetId === undefined || context.body.examSetId === null
            ? positiveId(round.examConfig?.examSetId)
            : (typeof context.body.examSetId === 'number' ? positiveId(context.body.examSetId) : null);
        if (!requested) throw authoringError('INVALID_RESULT', 'A valid exam set is required.', 'examSetId');
        if (!configured.has(requested)) throw authoringError('EXAM_SET_NOT_FOUND', 'Exam set not found in this course.', 'examSetId');

        const result = await resetRoundExamResult(prisma, enrollment.id, requested);
        await writeAdminAudit({
            organizationId: context.organizationId,
            actorUserId: context.session.uid,
            action: 'RESET',
            entity: 'EXAM_RESULT',
            entityId: Number(enrollment.id),
            message: 'Reset learner exam result',
            details: {
                courseId: Number(course.id),
                roundId: Number(round.id),
                examSetId: requested,
                learnerId: Number(enrollment.userId),
                attemptsDeleted: Number(result?.count || 0),
            },
        });
        return NextResponse.json({ success: true, attemptsDeleted: Number(result?.count || 0) });
    } catch (error) {
        return respondAuthoringError(error);
    }
}
