/**
 * Who may read a certificate's PDF / render data: an admin, the holder, or an
 * instructor of the course (course certificates only).
 *
 * The holder is `cert.userId` when set (every path certificate, and course
 * certificates since 2026-11-14) or the enrolment's learner. Being assigned to
 * the same learning path is NOT enough: that used to let every learner on a
 * path open every other learner's path certificate.
 */
export async function canAccessCertificate(session, cert) {
    if (session.isAdmin) return true;
    const uid = Number(session.uid);
    if (cert.userId !== null && cert.userId !== undefined && Number(cert.userId) === uid) return true;
    if (Number(cert.enrollment?.userId) === uid) return true;
    if (cert.learningPathId) return false;
    const course = cert.enrollment?.courses;
    return String(session.role).toLowerCase() === 'instructor' && (Number(course?.createdById) === uid || Boolean(course?.course_instructors?.some((row) => Number(row.userId) === uid)));
}

/**
 * True while an issued course certificate is held until its learner answers
 * the course's required questionnaire (phase3-questionnaire.md, certificate
 * gate). Legacy completion paths issue certificates without this check, so the
 * download and the learner list apply it too. Path certificates are never held.
 */
export function isHeldByQuestionnaire(cert) {
    if (cert?.learningPathId) return false;
    const questionnaire = cert?.enrollment?.courses?.questionnaire;
    if (!questionnaire || !questionnaire.enabled || !questionnaire.requiredForCertificate || questionnaire.deletedAt) return false;
    const responses = Array.isArray(cert.enrollment.questionnaireResponses) ? cert.enrollment.questionnaireResponses : [];
    return !responses.some((row) => String(row.questionnaireId) === String(questionnaire.id));
}
