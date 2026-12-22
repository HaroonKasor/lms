// B5.1 course completion: what the learner can do next.
//
// Certificate states come from GET /api/certificates (docs/specs/phase2-learner.md):
//   issued  → { status: "issued", verifyCode }
//   held    → { status: "pending", reasonCode: "QUESTIONNAIRE_REQUIRED" }
//   none    → no row for the course (no certificate, revoked, or not issued yet)
// Questionnaire states come from GET /api/courses/:id/questionnaire
// (docs/specs/phase3-questionnaire.md): NOT_REQUIRED | AVAILABLE |
// ALREADY_ANSWERED | NOT_ELIGIBLE, plus requiredForCertificate.

const CODE = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * @returns {{
 *   certificate: 'issued' | 'needsQuestionnaire' | 'notYet' | 'none',
 *   primary: { kind: 'certificate' | 'questionnaire', href: string } | null,
 *   questionnaireHref: string | null,   // optional questionnaire, offered as a link
 *   showAllCertificates: boolean,
 * }}
 */
export function nextSteps({ courseId, hasCertificate = false, certificate = null, questionnaire = null } = {}) {
    const id = Number(courseId);
    const questionnaireUrl = `/courses/${id}/questionnaire`;
    const qStatus = questionnaire?.status || null;
    const qAvailable = qStatus === 'AVAILABLE';
    const qRequired = qAvailable && questionnaire?.requiredForCertificate === true;

    let state = 'none';
    if (certificate?.status === 'issued' && CODE.test(String(certificate.verifyCode || ''))) state = 'issued';
    else if (certificate?.status === 'pending' && certificate?.reasonCode === 'QUESTIONNAIRE_REQUIRED') state = 'needsQuestionnaire';
    else if (hasCertificate && qRequired) state = 'needsQuestionnaire';
    else if (hasCertificate) state = 'notYet';

    let primary = null;
    if (state === 'issued') primary = { kind: 'certificate', href: `/certificates/${encodeURIComponent(certificate.verifyCode)}` };
    if (state === 'needsQuestionnaire') primary = { kind: 'questionnaire', href: questionnaireUrl };

    return {
        certificate: state,
        primary,
        // An open questionnaire that does not gate anything is still offered.
        questionnaireHref: qAvailable && state !== 'needsQuestionnaire' ? questionnaireUrl : null,
        showAllCertificates: Boolean(hasCertificate) || state === 'issued' || state === 'needsQuestionnaire',
    };
}

/** The course's row in GET /api/certificates (issued wins over held). */
export function pickCertificate(list, courseId) {
    const rows = (Array.isArray(list) ? list : []).filter((row) => Number(row?.courseId) === Number(courseId) && row?.kind !== 'path');
    return rows.find((row) => row.status === 'issued') || rows.find((row) => row.status === 'pending') || null;
}

/** Watched seconds → "2 ชม. 05 นาที" / "45 นาที" / "1 นาที". */
export function formatWatched(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const minutes = Math.max(total > 0 ? 1 : 0, Math.round(total / 60));
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0) return `${h} ชม. ${String(m).padStart(2, '0')} นาที`;
    return `${m} นาที`;
}
