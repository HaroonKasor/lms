// apiFetch failures → what the auth screens show. Login answers wrong
// credentials with one generic message (never "no such user"); 401 and 403
// read differently; 429 says how long to wait when the server tells us.

import { s } from './strings';

/** "2 นาที" / "45 วินาที" from Retry-After seconds, or '' when unknown. */
export function waitText(retryAfter) {
    const secs = Math.ceil(Number(retryAfter) || 0);
    if (secs <= 0) return '';
    return secs >= 60 ? s.waitMinutes(Math.ceil(secs / 60)) : s.waitSeconds(secs);
}

function rateLimited(result) {
    const wait = waitText(result?.error?.retryAfter);
    return wait ? s.errors.rateLimitedFor(wait) : s.errors.rateLimited;
}

/** POST /api/auth/login → { message, kind? } (kind: 'unverified' | 'closed' | 'rate'). */
export function loginFailure(result) {
    const status = Number(result?.status) || 0;
    const code = result?.error?.code || '';
    if (status === 429 || code === 'RATE_LIMITED') {
        // Network/capacity limit: say so, never "failed" or anything about the account.
        const wait = waitText(result?.error?.retryAfter);
        return { message: wait ? s.errors.loginNetworkBusyFor(wait) : s.errors.loginNetworkBusy, kind: 'rate' };
    }
    if (code === 'EMAIL_NOT_VERIFIED') return { message: s.unverifiedBody, kind: 'unverified' };
    if (code === 'ACCOUNT_CLOSED') return { message: s.errors.accountClosed, kind: 'closed' };
    if (status === 401 || status === 403) return { message: s.errors.invalidCredentials };
    if (status === 400) return { message: s.errors.credentialsRequired };
    if (status === 0) return { message: result?.error?.message || s.errors.generic };
    return { message: s.errors.generic };
}

// Legacy register errors are English sentences without a field; map them.
const REGISTER_LEGACY = [
    [/email already registered/i, 'email', s.errors.emailTaken],
    [/username already taken/i, 'username', ''],
    [/^email is required/i, 'email', s.errors.emailRequired],
    [/invalid email/i, 'email', s.errors.emailInvalid],
    [/^password is required/i, 'password', s.errors.passwordRequired],
    [/password must be \d+-\d+ characters/i, 'password', s.errors.passwordLength],
    [/password must not contain spaces/i, 'password', s.errors.passwordSpaces],
    [/letters and numbers/i, 'password', s.errors.passwordMix],
    [/full name/i, 'fullName', s.errors.fullNameLength],
    [/username/i, 'username', ''],
];

/** A coded error's own message, when the backend sent one. */
function backendMessage(raw) {
    return raw && typeof raw === 'object' && typeof raw.message === 'string' && raw.message.trim() ? raw.message.trim() : '';
}

const REGISTER_CODES = {
    EMAIL_TAKEN: ['email', s.errors.emailTaken],
    EMAIL_ALREADY_REGISTERED: ['email', s.errors.emailTaken],
    INVALID_EMAIL: ['email', s.errors.emailInvalid],
    INVALID_PASSWORD: ['password', s.errors.passwordLength],
    INVALID_FULL_NAME: ['fullName', s.errors.fullNameLength],
    USERNAME_TAKEN: ['username', ''],
};

/**
 * POST /api/auth/register → { field?, message?, retryUsername?, kind? }.
 * Coded `{error:{code, field}}` wins; the legacy English text is mapped.
 */
export function registerFailure(result) {
    const status = Number(result?.status) || 0;
    if (status === 429) return { message: rateLimited(result) };
    const raw = result?.data?.error;
    const code = raw && typeof raw === 'object' ? raw.code : result?.error?.code;
    if (code === 'EMAIL_DELIVERY_UNAVAILABLE') return { kind: 'delivery', message: s.errors.deliveryUnavailable };
    // The password rule is the backend's to state (length, mix, spaces …); its
    // Thai message names the exact rule, so it wins over our generic line.
    if (code === 'INVALID_PASSWORD') return { field: 'password', message: backendMessage(raw) || s.errors.passwordLength };
    if (code && REGISTER_CODES[code]) {
        const [field, message] = REGISTER_CODES[code];
        return field === 'username' ? { retryUsername: true } : { field, message };
    }
    if (raw && typeof raw === 'object' && raw.field && ['email', 'password', 'fullName'].includes(raw.field)) {
        return { field: raw.field, message: raw.message || s.errors.generic };
    }
    const text = typeof raw === 'string' ? raw : '';
    for (const [pattern, field, message] of REGISTER_LEGACY) {
        if (pattern.test(text)) return field === 'username' ? { retryUsername: true } : { field, message };
    }
    return { message: status === 0 ? result?.error?.message || s.errors.generic : s.errors.generic };
}

/** POST /api/auth/forgot-password / resend-verification failures. */
export function emailRequestFailure(result) {
    const status = Number(result?.status) || 0;
    if (status === 429) return { message: rateLimited(result), retryAfter: Number(result?.error?.retryAfter) || 60 };
    if (status === 400) return { field: 'email', message: s.errors.emailInvalid };
    return { message: result?.error?.message || s.errors.generic };
}

/** POST /api/auth/reset-password failures. */
export function resetFailure(result) {
    const raw = result?.data?.error;
    const text = typeof raw === 'string' ? raw : raw?.message || '';
    const code = raw && typeof raw === 'object' ? raw.code : '';
    if (Number(result?.status) === 429) return { message: rateLimited(result) };
    if (/invalid or expired|reset token|not available/i.test(text) || ['INVALID_RESET_TOKEN', 'RESET_TOKEN_EXPIRED'].includes(code)) {
        return { kind: 'badLink', message: s.errors.resetLinkInvalid };
    }
    if (code === 'INVALID_PASSWORD') return { field: 'password', message: backendMessage(raw) || s.errors.passwordLength };
    if (/password/i.test(text)) return { field: 'password', message: s.errors.passwordLength };
    return { message: s.errors.generic };
}

/**
 * POST /api/me/password failures → { field?: 'current' | 'next', message }.
 * The server's own Thai message wins for coded field errors.
 */
export function changePasswordFailure(result) {
    const status = Number(result?.status) || 0;
    const code = result?.error?.code || '';
    const message = result?.error?.message || '';
    if (status === 429 || code === 'RATE_LIMITED') return { message: rateLimited(result) };
    if (code === 'WRONG_PASSWORD') return { field: 'current', message: message || s.errors.wrongCurrentPassword };
    if (code === 'INVALID_PASSWORD' && result?.error?.field === 'newPassword') return { field: 'next', message: message || s.errors.passwordLength };
    if (code === 'NO_PASSWORD_SET') return { message: s.errors.noPasswordSet };
    if (status === 0) return { message: message || s.errors.generic };
    return { message: s.errors.generic };
}

/** Thai text for /login?error=google_* (unknown codes get the fallback). */
export function googleErrorMessage(code) {
    const key = String(code || '');
    if (!key) return '';
    return s.googleErrors[key] || s.googleErrors.fallback;
}
