// The one course-completion -> certificate decision (P7-BUG-004).
// Every completion path (legacy section recompute, lesson package, book, quiz,
// media player, xAPI, questionnaire release) asks here which setting governs
// the course and issues through the shared, questionnaire-gated issuers.
//
// Source of truth: an authored course (authoringType set and a course/round
// `authoringCertificate`) follows the round rules of course-authoring.md
// (`effectiveRoundValue`, EXAM never issues). Only a course without authoring
// settings (seeded/legacy) falls back to has_certificate/certificate_mode and
// the per-section compat settings.
import { effectiveRoundValue } from './rules';
import { issueLegacyAutoCertificate, requestCourseCertificate } from './certificates';
import { getSectionCompatMaps } from '@/lib/server/compat-db';
import { resolveEffectiveCertificateConfig } from '@/lib/server/section-runtime';

/** Course columns the decision needs (allowlist for enrolment selects). */
export const COURSE_CERTIFICATE_SELECT = {
    id: true,
    authoringType: true,
    authoringCertificate: true,
    autoApproveCertificate: true,
    hasCertificate: true,
    certificateMode: true,
    questionnaireId: true,
    questionnaire: { select: { enabled: true, requiredForCertificate: true, deletedAt: true } },
};

/** Round columns the decision needs. */
export const ROUND_CERTIFICATE_SELECT = { authoringCertificate: true, autoApproveCertificate: true };

/** True when the authoring settings (not the legacy columns) govern the course. */
export function isAuthoringCertificateCourse(course, round = null) {
    return Boolean(course?.authoringType) && effectiveRoundValue(round, course, 'authoringCertificate') !== null;
}

/**
 * { source: 'authoring'|'legacy', required, mode: 'auto'|'manual'|'none' }.
 * `sectionId` only matters for legacy courses (per-section compat settings).
 */
export async function resolveCourseCertificatePolicy({ course, round = null, sectionId = null }) {
    if (isAuthoringCertificateCourse(course, round)) {
        const required = course.authoringType !== 'EXAM' && effectiveRoundValue(round, course, 'authoringCertificate') === 'issue';
        const mode = !required ? 'none' : effectiveRoundValue(round, course, 'autoApproveCertificate') ? 'auto' : 'manual';
        return { source: 'authoring', required, mode };
    }
    const id = Number(sectionId);
    const validSectionId = Number.isSafeInteger(id) && id > 0 ? id : null;
    const maps = validSectionId ? await getSectionCompatMaps([validSectionId]) : null;
    const config = resolveEffectiveCertificateConfig({
        courseHasCertificate: course?.hasCertificate,
        courseCertificateMode: course?.certificateMode,
        sectionId: validSectionId,
        sectionSettingsBySectionId: maps?.sectionSettingsBySectionId || {},
    });
    return { source: 'legacy', required: Boolean(config.required), mode: config.required ? config.mode : 'none' };
}

/**
 * Issues (or queues) the certificate for a completed enrolment by `policy`.
 * enrollment: { id, userId, courseId, courses, cohorts, organization_users: { users } }.
 * Returns { status, issued } with status ISSUED | QUESTIONNAIRE_REQUIRED |
 * PENDING_APPROVAL | REJECTED | NONE. Idempotent: issue-once, a decided
 * request is never reopened.
 */
export async function issueCompletionCertificate(tx, enrollment, policy, issuedById = null) {
    if (!policy?.required) return { status: 'NONE', issued: false };
    if (policy.source === 'authoring') {
        const result = await requestCourseCertificate(tx, enrollment);
        if (result?.pending) return { status: 'QUESTIONNAIRE_REQUIRED', issued: false };
        if (result?.certificate || result?.issued) return { status: 'ISSUED', issued: Boolean(result.issued) };
        const requestStatus = result?.request?.status;
        if (requestStatus === 'pending') return { status: 'PENDING_APPROVAL', issued: false };
        if (requestStatus === 'approved') return { status: 'ISSUED', issued: false };
        if (requestStatus === 'rejected') return { status: 'REJECTED', issued: false };
        return { status: 'NONE', issued: false };
    }
    if (policy.mode === 'auto') {
        const result = await issueLegacyAutoCertificate(tx, enrollment, issuedById);
        if (result?.pending) return { status: 'QUESTIONNAIRE_REQUIRED', issued: false };
        return { status: 'ISSUED', issued: Boolean(result?.issued) };
    }
    // Legacy manual mode keeps its admin-notification queue (no request row).
    return { status: 'PENDING_APPROVAL', issued: false };
}
