// Certificate release after a required questionnaire is answered.
import prisma from '@/lib/prisma';
import { issueCompletionCertificate, resolveCourseCertificatePolicy } from '@/lib/course-authoring/completion-certificate';

/**
 * Releases the course certificate the questionnaire gate was holding.
 * Authoring courses go through requestCourseCertificate (round rules);
 * legacy courses with an automatic certificate go through the same gated
 * legacy issuer the completion paths use. Idempotent (issue-once), so it is
 * safe to call again when a learner retries after a failed release.
 * Returns true only when this call issued a new certificate.
 */
export async function releaseCertificateAfterQuestionnaire({ enrollmentId, courseId }) {
    const completed = await prisma.enrollment.findUnique({
        where: { id_courseId: { id: enrollmentId, courseId } },
        include: {
            courses: { include: { questionnaire: true, sections: { where: { isActive: true }, orderBy: [{ orderNo: 'asc' }, { id: 'asc' }], select: { id: true }, take: 1 } } },
            cohorts: true,
            organization_users: { select: { users: { select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true } } } } } },
        },
    });
    if (!completed || completed.status !== 'completed') return false;
    // The shared completion decision (P7-BUG-004): authoring round rules, or
    // the legacy columns for a course without authoring settings.
    const policy = await resolveCourseCertificatePolicy({
        course: completed.courses,
        round: completed.cohorts,
        sectionId: completed.courses?.sections?.[0]?.id ?? null,
    });
    if (!policy.required) return false;
    const outcome = await prisma.$transaction((tx) => issueCompletionCertificate(tx, completed, policy));
    return outcome.status === 'ISSUED' && Boolean(outcome.issued);
}
