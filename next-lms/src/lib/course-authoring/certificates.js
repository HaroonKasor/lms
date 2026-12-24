import { authoringError, effectiveRoundValue } from './rules';
import { generateCertificateVerifyCode } from '@/lib/certificates/verification-code';
import { publicUserName } from '@/lib/server/public-user';

/**
 * The one questionnaire gate (phase3-questionnaire.md): true while the
 * course's enabled, required questionnaire is unanswered by this learner.
 * Reads the course binding itself when the caller's enrollment lacks it.
 */
export async function isHeldForQuestionnaire(tx, enrollment) {
    let course = enrollment?.courses;
    const needsLookup = !course || course.questionnaireId === undefined || (course.questionnaireId && course.questionnaire === undefined);
    if (needsLookup && typeof tx.course?.findUnique === 'function') {
        course = await tx.course.findUnique({
            where: { id: enrollment.courseId },
            select: { questionnaireId: true, questionnaire: { select: { enabled: true, requiredForCertificate: true, deletedAt: true } } },
        });
    }
    const questionnaire = course?.questionnaire;
    if (!course?.questionnaireId || !questionnaire?.enabled || !questionnaire.requiredForCertificate || questionnaire.deletedAt) return false;
    const response = await tx.questionnaireResponse.findUnique({
        where: {
            questionnaireId_courseId_userId: {
                questionnaireId: course.questionnaireId,
                courseId: enrollment.courseId,
                userId: enrollment.userId,
            },
        },
        select: { id: true },
    });
    return !response;
}

/**
 * Legacy auto-certificate completion paths (enrollments PATCH, quizzes,
 * xAPI) issue through here so the questionnaire gate applies to them too.
 * Legacy courses carry no authoring certificate settings, so they cannot use
 * requestCourseCertificate's round rules; the gate is shared instead.
 */
export async function issueLegacyAutoCertificate(tx, enrollment, issuedById = null) {
    if (await isHeldForQuestionnaire(tx, enrollment)) return { pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED', issued: false };
    return issueCertificate(tx, enrollment, issuedById);
}

/** Creates a round-governed certificate request or issues immediately on completion. */
export async function requestCourseCertificate(tx, enrollment) {
    const course = enrollment?.courses;
    const round = enrollment?.cohorts;
    if (!course || course.authoringType === 'EXAM') return { skipped: true };
    if (effectiveRoundValue(round, course, 'authoringCertificate') !== 'issue') return { skipped: true };
    if (await isHeldForQuestionnaire(tx, enrollment)) return { pending: true, reasonCode: 'QUESTIONNAIRE_REQUIRED' };
    const autoApprove = effectiveRoundValue(round, course, 'autoApproveCertificate');
    if (autoApprove) {
        const result = await issueCertificate(tx, enrollment);
        return { certificate: result.certificate, issued: result.issued };
    }
    // A decision is immutable.  A later completion/retry must not turn an
    // approved or rejected request back into a pending request.
    const existing = await tx.certificateRequest.findUnique({ where: { enrollmentId: enrollment.id } });
    if (existing) return { request: existing, issued: false };
    const request = await tx.certificateRequest.create({
        data: { enrollmentId: enrollment.id, status: 'pending' },
    });
    return { request, issued: false };
}

/** Resolves a certificate request, issuing only approved requests. */
export async function decideCertificateRequest(tx, request, decision, actorId) {
    if (request.status !== 'pending') throw authoringError('CERTIFICATE_REQUEST_DECIDED', 'Certificate request has already been decided.');
    if (!['approved', 'rejected'].includes(decision)) {
        throw authoringError(
            'INVALID_CERTIFICATE_DECISION',
            'Decision must be approved or rejected.',
            'decision'
        );
    }
    // Claim the pending request atomically. Concurrent callers may both have
    // read it as pending, but only one update can change that status.
    const { count } = await tx.certificateRequest.updateMany({
        where: { id: request.id, status: 'pending' },
        data: { status: decision, decidedAt: new Date(), decidedById: actorId },
    });
    if (count !== 1) {
        const existing = await tx.certificateRequest.findUnique({ where: { id: request.id }, select: { id: true } });
        if (!existing) throw authoringError('CERTIFICATE_REQUEST_NOT_FOUND', 'ไม่พบคำขอใบรับรอง');
        throw authoringError('CERTIFICATE_REQUEST_DECIDED', 'คำขอใบรับรองนี้ได้รับการพิจารณาแล้ว');
    }

    const updated = await tx.certificateRequest.findUniqueOrThrow({
        where: { id: request.id },
        select: {
            id: true,
            enrollmentId: true,
            status: true,
            decidedAt: true,
            decidedById: true,
            ...(decision === 'approved' && {
                enrollment: {
                    select: {
                        id: true,
                        userId: true,
                        organization_users: {
                            select: { users: { select: { profile: { select: { firstName: true, lastName: true } } } } },
                        },
                    },
                },
            }),
        },
    });
    if (decision === 'approved') await issueCertificate(tx, updated.enrollment, actorId);
    // The enrolment/user rows above are for issuing only; callers (and the API
    // response) get the decision fields, never a user row (4c HIGH leak).
    return {
        id: updated.id,
        enrollmentId: updated.enrollmentId,
        status: updated.status,
        decidedAt: updated.decidedAt,
        decidedById: updated.decidedById,
    };
}

/**
 * Issue once only.  In particular, never revive a revoked certificate and do
 * not rewrite an issued date/name on a completed retry.
 */
export async function issueCertificate(tx, enrollment, issuedById = null) {
    const existing = await tx.certificate.findUnique({ where: { enrollmentId: enrollment.id } });
    if (existing) return { certificate: existing, issued: false };
    const user = enrollment?.organization_users?.users;
    const recipientName = publicUserName(user);
    try {
        const certificate = await tx.certificate.create({
            data: {
            enrollmentId: enrollment.id,
            userId: enrollment.userId ?? null,
            verifyCode: generateCertificateVerifyCode(),
            recipientName,
            issuedById: issuedById || null,
            issuedAt: new Date(),
            status: 'issued',
            },
        });
        return { certificate, issued: true };
    } catch (error) {
        // The unique enrollment constraint is the concurrency guard.  A
        // concurrent issuer wins without changing its immutable certificate.
        if (error?.code === 'P2002') {
            const certificate = await tx.certificate.findUnique({ where: { enrollmentId: enrollment.id } });
            if (certificate) return { certificate, issued: false };
        }
        throw error;
    }
}
