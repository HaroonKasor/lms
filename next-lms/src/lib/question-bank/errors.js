import { codedError } from '@/lib/server/api-errors';

const STATUS_BY_CODE = {
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    COURSE_FORBIDDEN: 403,
    ENROLLMENT_REQUIRED: 403,
    BANK_NOT_FOUND: 404,
    CATEGORY_NOT_FOUND: 404,
    QUESTION_NOT_FOUND: 404,
    QUIZ_NOT_FOUND: 404,
    COURSE_NOT_FOUND: 404,
    ATTEMPT_NOT_FOUND: 404,
    BANK_IN_USE: 409,
    CATEGORY_EXISTS: 409,
    CATEGORY_NOT_EMPTY: 409,
    QUESTION_IN_USE: 409,
    QUIZ_IN_USE: 409,
    QUIZ_RULES_LOCKED: 409,
    ATTEMPTS_EXHAUSTED: 409,
    ATTEMPT_EXPIRED: 409,
    ATTEMPT_SUBMITTED: 409,
    ATTEMPT_FLOW_REQUIRED: 409,
    FILE_TOO_LARGE: 413,
    IMPORT_HAS_ERRORS: 422,
    RATE_LIMITED: 429,
    INTERNAL_ERROR: 500,
};

/** A coded, Thai-message error for the question-bank modules. */
export function qbError(code, message, field = null, status = null) {
    const error = new Error(message);
    error.code = code;
    error.field = field;
    error.status = status;
    error.isQuestionBankError = true;
    return error;
}

/** Maps a thrown error to the coded JSON response (unknown errors → 500, no details). */
export function respondQbError(error, context = 'question-bank') {
    if (error?.isQuestionBankError) {
        const status = error.status || STATUS_BY_CODE[error.code] || 400;
        const response = codedError(status, error.code, error.message, error.field || null, error.headers || {});
        if (error.body) {
            return new Response(JSON.stringify({ error: { code: error.code, message: error.message }, ...error.body }), {
                status,
                headers: { 'content-type': 'application/json' },
            });
        }
        return response;
    }
    console.error(`[${context}] failed`, { name: error?.name, code: error?.code });
    return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
}

/** Positive integer id from a route param, else INVALID_ID. */
export function parseId(value, field = 'id') {
    const text = String(value ?? '');
    if (!/^\d{1,15}$/.test(text) || Number(text) <= 0) throw qbError('INVALID_ID', 'รหัสไม่ถูกต้อง', field);
    return Number(text);
}
