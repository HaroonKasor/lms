// What a submitted quiz attempt does to the enrolment: shared by the legacy
// POST /api/quizzes submit and the attempt flow (POST /api/quizzes/attempts/:id/submit).
// Moved here unchanged from the legacy route.
import prisma from '@/lib/prisma';
import { createAdminNotification, createNotification } from '@/lib/server/notifications';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
import {
    COURSE_CERTIFICATE_SELECT,
    ROUND_CERTIFICATE_SELECT,
    issueCompletionCertificate,
    resolveCourseCertificatePolicy,
} from '@/lib/course-authoring/completion-certificate';
import { mediaPlayerCompleted } from '@/lib/media/completion';

function resolveDisplayName(user) {
    const first = String(user?.profile?.firstName || '').trim();
    const last = String(user?.profile?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim();
    return full || String(user?.username || '').trim() || 'Learner';
}

const USER_NAME_SELECT = { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true } } };

/**
 * Security review M5: a quiz pass completes the course only when every
 * trackable (non-quiz) active section is completed too, and a media-bound
 * course's clips meet its own rule (the same rule as recomputeLegacyCourse).
 * An EXAM course, or a course whose only content is the quiz, completes on
 * the pass alone.
 */
export async function courseContentCompleted({ enrollmentId, courseId, userId, course }) {
    if (course?.authoringType === 'EXAM') return true;
    const sections = await prisma.section.findMany({ where: { courseId, isActive: true }, select: { id: true, sectionType: true } });
    const trackable = sections.filter((section) => String(section.sectionType || '').toLowerCase() !== 'quiz');
    if (trackable.length) {
        const done = await prisma.learningProgress.count({ where: { enrollmentId, sectionId: { in: trackable.map((section) => section.id) }, status: 'completed' } });
        if (done < trackable.length) return false;
    }
    if (course?.mediaCourseId && !(await mediaPlayerCompleted({ userId, mediaCourseId: course.mediaCourseId }))) return false;
    return true;
}

/** True when this enrolment has passed a published quiz of the course. */
export async function hasPassedCourseQuiz({ enrollmentId, courseId }, db = prisma) {
    return (await db.quizAttempt.count({ where: { enrollmentId, passed: true, quizzes: { courseId, status: 'published' } } })) > 0;
}

/**
 * quiz: { sectionId, course: { id, title, organization_id } }
 * enrollment: { id, status, completedAt }
 * Returns the certificate state for the response. The certificate setting is
 * read from the course/round authoring model (the legacy columns only for a
 * course without one), so authored courses issue too (P7-BUG-004).
 */
export async function applyQuizResult({ quiz, enrollment, userId, passed }) {
    const sectionId = Number.isInteger(Number(quiz?.sectionId)) && Number(quiz.sectionId) > 0 ? Number(quiz.sectionId) : null;
    const governing = await prisma.enrollment.findUnique({
        where: { id: enrollment.id },
        select: { id: true, userId: true, courseId: true, courses: { select: { ...COURSE_CERTIFICATE_SELECT, mediaCourseId: true } }, cohorts: { select: ROUND_CERTIFICATE_SELECT } },
    });
    const effectiveCertificate = await resolveCourseCertificatePolicy({ course: governing?.courses || quiz?.course, round: governing?.cohorts || null, sectionId });
    let certificateState = { required: effectiveCertificate.required, mode: effectiveCertificate.mode, status: 'NONE' };
    if (!passed) return certificateState;
    const courseId = governing?.courseId ?? quiz.course.id;
    if (!(await courseContentCompleted({ enrollmentId: enrollment.id, courseId, userId, course: governing?.courses || quiz.course }))) {
        // The pass is recorded on the attempt; the course completes (and the
        // certificate is decided) once the remaining sections are done.
        return { ...certificateState, reasonCode: 'CONTENT_INCOMPLETE' };
    }

    const organizationId = quiz.course.organization_id;
    const courseTitle = String(quiz.course?.title || 'Course').trim();
    const wasCompletedBefore = String(enrollment.status || '').toLowerCase() === 'completed' || Boolean(enrollment.completedAt);
    await prisma.enrollment.update({
        where: { id: enrollment.id },
        data: { status: 'completed', progressPercent: 100, completedAt: new Date() },
    });

    const completedUser = await prisma.user.findUnique({ where: { id: userId }, select: USER_NAME_SELECT });
    await issueCompletedPathCertificates({ prisma, userId, organizationId, recipientName: resolveDisplayName(completedUser) });

    if (!wasCompletedBefore) {
        await createNotification({
            organizationId,
            type: 'COURSE_COMPLETED',
            title: 'Course Completed',
            message: `You completed "${courseTitle}". Great job!`,
            payload: { kind: 'course_completed', enrollmentId: Number(enrollment.id || 0), courseId: Number(quiz.course?.id || 0), actionUrl: '/training-results' },
            severity: 'info',
            category: 'COURSE',
            createdBy: userId,
            recipientUserIds: [Number(userId || 0)],
        });
    }

    if (!effectiveCertificate.required) return certificateState;
    const outcome = await prisma.$transaction((tx) => issueCompletionCertificate(
        tx,
        { ...enrollment, ...(governing || {}), courseId: governing?.courseId ?? quiz.course.id, userId, organization_users: { users: completedUser } },
        effectiveCertificate,
    ));
    if (outcome.status === 'QUESTIONNAIRE_REQUIRED') {
        // Held by the course's required questionnaire: issued after the learner answers it.
        return { required: true, mode: effectiveCertificate.mode, status: 'QUESTIONNAIRE_REQUIRED' };
    }
    if (outcome.status === 'ISSUED') {
        if (outcome.issued) await createNotification({
            organizationId,
            type: 'CERTIFICATE_ISSUED',
            title: 'Certificate Issued',
            message: `Your certificate for "${courseTitle}" is ready.`,
            payload: { kind: 'certificate_issued', enrollmentId: Number(enrollment.id || 0), courseId: Number(quiz.course?.id || 0), actionUrl: '/training-results' },
            severity: 'info',
            category: 'COURSE',
            createdBy: userId,
            recipientUserIds: [Number(userId || 0)],
        });
        certificateState = { required: true, mode: effectiveCertificate.mode, status: 'ISSUED' };
    } else if (outcome.status === 'PENDING_APPROVAL') {
        if (!wasCompletedBefore) {
            await createAdminNotification({
                organizationId,
                type: 'CERTIFICATE_APPROVAL_REQUESTED',
                title: 'Certificate Approval Requested',
                message: `${resolveDisplayName(completedUser)} requested certificate approval for "${courseTitle}".`,
                payload: {
                    kind: 'certificate_approval_requested',
                    enrollmentId: Number(enrollment.id || 0),
                    courseId: Number(quiz.course?.id || 0),
                    userId: Number(userId || 0),
                    actionUrl: '/admin-dashboard/report/certificate-report',
                },
                severity: 'info',
                category: 'COURSE',
                createdBy: userId,
            });
        }
        certificateState = { required: true, mode: effectiveCertificate.mode, status: 'PENDING_APPROVAL' };
    } else if (outcome.status === 'REJECTED') {
        certificateState = { required: true, mode: effectiveCertificate.mode, status: 'REJECTED' };
    }
    return certificateState;
}
