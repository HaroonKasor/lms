import { codedError } from '@/lib/server/api-errors';
import { isRetryableTransactionError, isProgressDatabaseUnavailable, PROGRESS_BUSY_MESSAGE } from '@/lib/server/db-retry';

export { PROGRESS_BUSY_MESSAGE };

/** Only the unique keys that serialize quiz attempts and certificate issuance. */
export function isQuizProgressContentionError(error) {
    if (error?.code === 'PROGRESS_BUSY') return true;
    if (error?.code !== 'P2002') return isRetryableTransactionError(error);
    const meta = error.meta;
    const constraint = meta?.driverAdapterError?.cause?.constraint;
    const target = `${meta?.target || ''} ${meta?.constraint || ''} ${meta?.constraintName || ''} ${constraint?.index || ''} ${constraint?.fields || ''}`;
    return /uq_certificates_enrollment|uq_certificate_requests_enrollment|uq_quiz_attempts_enrollment_quiz_attempt/i.test(target)
        || (['Certificate', 'CertificateRequest'].includes(meta?.modelName) && /enrollment_?id/i.test(target))
        || (meta?.modelName === 'QuizAttempt' && /enrollment_?id/i.test(target) && /quiz_?id/i.test(target) && /attempt_?no/i.test(target));
}

/** Shared by HTTP progress endpoints so availability failures never trigger contention retries. */
export function progressUnavailableResponse(error, context) {
    if (!isProgressDatabaseUnavailable(error)) return null;
    console.error('[' + context + '] transaction unavailable', { code: error.code });
    return codedError(503, 'SERVICE_UNAVAILABLE', 'ระบบไม่พร้อมให้บริการชั่วคราว กรุณาลองใหม่อีกครั้ง', undefined, { 'Retry-After': '1' });
}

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
    PROGRESS_BUSY: 409,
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

// Quiz access failures share the player's reason codes and Thai messages.
export function quizEnrollmentError(reason) {
    const messages = {
        ENROLLMENT_REQUIRED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อนทำแบบทดสอบ',
        NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
        PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
        LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
        LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
    };
    const code = reason === 'NOT_ENROLLED' ? 'ENROLLMENT_REQUIRED' : reason;
    return Object.hasOwn(messages, code)
        ? qbError(code, messages[code], null, 403)
        : qbError('FORBIDDEN', messages.NOT_ACTIVE, null, 403);
}

/** Maps a thrown error to the coded JSON response (unknown errors → 500, no details). */
export function respondQbError(error, context = 'question-bank') {
    if (context === 'quiz-attempts' || context === 'quizzes/POST') {
        const unavailable = progressUnavailableResponse(error, context);
        if (unavailable) return unavailable;
        if (isQuizProgressContentionError(error)) {
            if (error?.code === 'P2028') console.error('[' + context + '] transaction contention', { code: error.code });
            return codedError(409, 'PROGRESS_BUSY', PROGRESS_BUSY_MESSAGE);
        }
    }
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
