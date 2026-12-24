// What a submitted quiz attempt does to the enrolment: shared by the legacy
// POST /api/quizzes submit and the attempt flow (POST /api/quizzes/attempts/:id/submit).
import prisma from '@/lib/prisma';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
import {
    COURSE_CERTIFICATE_SELECT,
    ROUND_CERTIFICATE_SELECT,
    issueCompletionCertificate,
    resolveCourseCertificatePolicy,
} from '@/lib/course-authoring/completion-certificate';
import { mediaPlayerCompleted } from '@/lib/media/completion';
import { evaluateMediaEnrollment } from '@/lib/media/access';
import { quizEnrollmentError } from '@/lib/question-bank/errors';
import { lockCompletionEnrollment, recordCourseCompleted, recordCompletionNotification } from '@/lib/server/learning-db';
import { withDeadlockRetry } from '@/lib/server/db-retry';

const QUIZ_TRANSACTION_OPTIONS = { isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 2_000 };

function resolveDisplayName(user) {
    const first = String(user?.profile?.firstName || '').trim();
    const last = String(user?.profile?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || String(user?.username || '').trim() || 'Learner';
}

const USER_NAME_SELECT = { id: true, username: true, profile: { select: { firstName: true, lastName: true } } };

/**
 * Security review M5: a quiz pass completes the course only when every
 * trackable (non-quiz) active section is completed too, and a media-bound
 * course's clips meet its own rule (the same rule as recomputeLegacyCourse).
 * An EXAM course, or a course whose only content is the quiz, completes on
 * the pass alone.
 */
export async function courseContentCompleted({ enrollmentId, courseId, userId, course }, db = prisma) {
    if (course?.authoringType === 'EXAM') return true;
    const sections = await db.section.findMany({ where: { courseId, isActive: true }, select: { id: true, sectionType: true } });
    const trackable = sections.filter((section) => String(section.sectionType || '').toLowerCase() !== 'quiz');
    if (trackable.length) {
        const done = await db.learningProgress.count({ where: { enrollmentId, sectionId: { in: trackable.map((section) => section.id) }, status: 'completed' } });
        if (done < trackable.length) return false;
    }
    if (course?.mediaCourseId && !(await mediaPlayerCompleted({ userId, mediaCourseId: course.mediaCourseId }, db))) return false;
    return true;
}

/** True when this enrolment has passed a published quiz of the course. */
export async function hasPassedCourseQuiz({ enrollmentId, courseId }, db = prisma) {
    return (await db.quizAttempt.count({ where: { enrollmentId, passed: true, quizzes: { courseId, status: 'published' } } })) > 0;
}

export const QUIZ_ENROLLMENT_ACCESS_SELECT = {
    courseId: true, startedAt: true, learningStartAt: true, learningEndAt: true,
    courses: { select: { compatAutoApprove: true } },
    cohorts: { select: { start_at: true, end_at: true } },
};

export const QUIZ_COMPLETION_ENROLLMENT_SELECT = {
    id: true, userId: true, courseId: true,
    courses: { select: { ...COURSE_CERTIFICATE_SELECT, mediaCourseId: true } },
    cohorts: { select: ROUND_CERTIFICATE_SELECT },
};

export function assertLearnableEnrollment(enrollment) {
    if (!enrollment) throw quizEnrollmentError('NOT_ENROLLED');
    const decision = evaluateMediaEnrollment(enrollment, {
        autoApproveByCourseId: { [enrollment.courseId]: enrollment.courses?.compatAutoApprove },
    });
    if (!decision.allowed) throw quizEnrollmentError(decision.reason);
}

/** Lock the exact enrollment and re-evaluate the player's access rule. */
export async function withLockedQuizEnrollment(enrollment, work, withSlot = (run) => run()) {
    return withDeadlockRetry(() => withSlot(() => prisma.$transaction(async (tx) => {
        const current = await lockCompletionEnrollment(tx, enrollment.id);
        if (!current) throw quizEnrollmentError('NOT_ENROLLED');
        const accessFields = await tx.enrollment.findUnique({
            where: { id: enrollment.id },
            select: QUIZ_ENROLLMENT_ACCESS_SELECT,
        });
        if (!accessFields) throw quizEnrollmentError('NOT_ENROLLED');
        const lockedEnrollment = { ...accessFields, ...current };
        assertLearnableEnrollment(lockedEnrollment);
        return work({ tx, current, lockedEnrollment });
    }, QUIZ_TRANSACTION_OPTIONS)));
}

/**
 * Serialize submissions and completion on the enrollment. Retry the entire
 * unit of work, including the attempt write, if the transaction deadlocks.
 * Resolve the certificate policy before reserving a transaction connection:
 * the legacy compatibility reader uses its own Prisma connection.
 */
export async function withQuizCompletionTransaction({ quiz, enrollment, withSlot, governingEnrollment }, work) {
    const sectionId = Number.isInteger(Number(quiz?.sectionId)) && Number(quiz.sectionId) > 0 ? Number(quiz.sectionId) : null;
    const governing = governingEnrollment ?? await prisma.enrollment.findUnique({
        where: { id: enrollment.id },
        select: QUIZ_COMPLETION_ENROLLMENT_SELECT,
    });
    const effectiveCertificate = await resolveCourseCertificatePolicy({ course: governing?.courses || quiz?.course, round: governing?.cohorts || null, sectionId });
    return withLockedQuizEnrollment(enrollment, (context) => work({ ...context, governing, effectiveCertificate }), withSlot);
}

/**
 * Returns the certificate state for the response. A submission supplies its
 * transaction so the attempt, certificate and notifications commit together.
 * Other completion callers use the same locked transaction on their own.
 */
export async function applyQuizResult(args, transaction = null) {
    if (!transaction) return withQuizCompletionTransaction(args, (context) => applyQuizResult(args, context));
    const { quiz, enrollment, userId, passed } = args;
    const { tx, current, governing, effectiveCertificate, lockedEnrollment } = transaction;
    // Grading may have crossed the learning deadline while holding the lock.
    assertLearnableEnrollment(lockedEnrollment);
    const certificateState = { required: effectiveCertificate.required, mode: effectiveCertificate.mode, status: 'NONE' };
    if (!passed) return certificateState;
    const courseId = governing?.courseId ?? quiz.course.id;
    if (!(await courseContentCompleted({ enrollmentId: enrollment.id, courseId, userId, course: governing?.courses || quiz.course }, tx))) {
        // The pass is recorded on the attempt; the course completes (and the
        // certificate is decided) once the remaining sections are done.
        return { ...certificateState, reasonCode: 'CONTENT_INCOMPLETE' };
    }

    const organizationId = quiz.course.organization_id;
    const courseTitle = String(quiz.course?.title || 'Course').trim();
    const completedUser = await tx.user.findUnique({ where: { id: userId }, select: USER_NAME_SELECT });
    const wasCompletedBefore = current.status === 'completed' || Boolean(current.completedAt);
    if (current.status !== 'completed' || !current.completedAt || Number(current.progressPercent) !== 100) {
        await tx.enrollment.update({
            where: { id: enrollment.id },
            data: { status: 'completed', progressPercent: 100, completedAt: current.completedAt || new Date() },
        });
    }

    await issueCompletedPathCertificates({ prisma: tx, userId, organizationId, recipientName: resolveDisplayName(completedUser) });
    const outcome = await issueCompletionCertificate(
        tx,
        { ...enrollment, ...(governing || {}), courseId, userId, organization_users: { users: completedUser } },
        effectiveCertificate,
    );

    // Only the winner records the completion event. All notifications commit
    // with completion and issuance, including the manual approval request.
    if (!wasCompletedBefore) {
        await recordCourseCompleted(tx, { organizationId, enrollmentId: enrollment.id, courseId, userId, courseTitle });
    }
    if (outcome.issued) {
        await recordCompletionNotification(tx, {
            organizationId, enrollmentId: enrollment.id, courseId, userId,
            type: 'CERTIFICATE_ISSUED', kind: 'certificate_issued',
            title: 'Certificate Issued', message: `Your certificate for "${courseTitle}" is ready.`,
        });
    }
    if (outcome.status === 'PENDING_APPROVAL' && !wasCompletedBefore) {
        const admins = await tx.userRole.findMany({
            where: { organization_id: organizationId, roles: { code: 'ADMIN' } },
            select: { userId: true },
        });
        await recordCompletionNotification(tx, {
            organizationId, enrollmentId: enrollment.id, courseId, userId,
            type: 'CERTIFICATE_APPROVAL_REQUESTED', kind: 'certificate_approval_requested',
            title: 'Certificate Approval Requested',
            message: `${resolveDisplayName(completedUser)} requested certificate approval for "${courseTitle}".`,
            recipientIds: [...new Set(admins.map((row) => row.userId))],
            payload: { userId: Number(userId), actionUrl: '/admin-dashboard/report/certificate-report' },
        });
    }
    if (!effectiveCertificate.required) return certificateState;
    return { ...certificateState, status: outcome.status };
}
