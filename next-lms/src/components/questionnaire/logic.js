// Pure helpers for the post-course questionnaire: the allow-listed payload
// from GET /api/courses/[id]/questionnaire, the POST body, and how server
// errors map onto questions.

export const STATUSES = new Set(['NOT_REQUIRED', 'AVAILABLE', 'ALREADY_ANSWERED', 'NOT_ELIGIBLE']);
const TYPES = new Set(['SCALE', 'CHOICE', 'TEXT']);
export const TEXT_MAX = 2000;

function positiveInt(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

/** GET body → { status, requiredForCertificate, questionnaire: { id, title, sections[] } | null }. */
export function sanitizeQuestionnaire(body) {
    const status = STATUSES.has(body?.status) ? body.status : null;
    const raw = body?.questionnaire;
    let questionnaire = null;
    if (raw && typeof raw === 'object' && positiveInt(raw.id)) {
        const sections = (Array.isArray(raw.sections) ? raw.sections : [])
            .map((section) => ({
                id: positiveInt(section?.id),
                title: text(section?.title, 200),
                questions: (Array.isArray(section?.questions) ? section.questions : [])
                    .filter((question) => positiveInt(question?.id) && TYPES.has(question?.type))
                    .map((question) => ({
                        id: positiveInt(question.id),
                        type: question.type,
                        text: text(question.text, 500),
                        required: question.required === true,
                        scaleMinLabel: text(question.scaleMinLabel, 40),
                        scaleMaxLabel: text(question.scaleMaxLabel, 40),
                        options: question.type === 'CHOICE'
                            ? (Array.isArray(question.options) ? question.options : [])
                                .filter((option) => positiveInt(option?.id))
                                .map((option) => ({ id: positiveInt(option.id), label: text(option.label, 200) }))
                            : [],
                    })),
            }))
            .filter((section) => section.id && section.questions.length);
        questionnaire = { id: positiveInt(raw.id), title: text(raw.title, 200), sections };
    }
    return { status, requiredForCertificate: body?.requiredForCertificate === true, questionnaire };
}

export function allQuestions(questionnaire) {
    return (questionnaire?.sections || []).flatMap((section) => section.questions);
}

/**
 * Answers state ({ [questionId]: value }) → POST body. Unanswered questions
 * are left out so the server's REQUIRED_UNANSWERED names them; optional
 * empty text is left out too.
 */
export function buildAnswers(questionnaire, answers) {
    const out = [];
    for (const question of allQuestions(questionnaire)) {
        const value = answers[question.id];
        if (value === undefined || value === null) continue;
        if (question.type === 'SCALE' && Number.isInteger(value) && value >= 1 && value <= 5) out.push({ questionId: question.id, scaleValue: value });
        else if (question.type === 'CHOICE' && positiveInt(value)) out.push({ questionId: question.id, optionId: value });
        else if (question.type === 'TEXT' && typeof value === 'string' && value.trim()) out.push({ questionId: question.id, textValue: value.trim().slice(0, TEXT_MAX) });
    }
    return out;
}

/**
 * A failed POST → { missing: [questionId], focusId, code }.
 * REQUIRED_UNANSWERED carries `missing` (all ids) and `field` (the first);
 * only ids that exist on this page are kept, in page order.
 */
export function missingFromError(questionnaire, result) {
    const code = result?.error?.code || result?.data?.error?.code || null;
    if (code !== 'REQUIRED_UNANSWERED') return { code, missing: [], focusId: null };
    const listed = Array.isArray(result?.data?.missing) ? result.data.missing.map(Number) : [];
    const field = Number(result?.error?.field ?? result?.data?.error?.field);
    const wanted = new Set(listed.length ? listed : Number.isFinite(field) ? [field] : []);
    const missing = allQuestions(questionnaire).map((question) => question.id).filter((id) => wanted.has(id));
    return { code, missing, focusId: missing[0] ?? null };
}

/** Questions with a type-specific required message, for the inline error. */
export function requiredMessageKey(type) {
    if (type === 'SCALE') return 'requiredScale';
    if (type === 'CHOICE') return 'requiredChoice';
    return 'requiredText';
}

/**
 * GET /api/certificates → this course's issued certificate for the preview,
 * or null. Only the fields the preview draws.
 */
export function pickCourseCertificate(items, courseId) {
    const list = Array.isArray(items) ? items : [];
    const found = list.find((item) => item?.status === 'issued' && Number(item?.courseId) === Number(courseId) && !item?.learningPathId && typeof item?.verifyCode === 'string');
    if (!found) return null;
    return {
        code: found.verifyCode,
        courseName: text(found.courseName || '', 200),
        recipientName: text(found.recipientName || '', 200),
        issuedAt: typeof found.issuedAt === 'string' ? found.issuedAt : null,
    };
}
