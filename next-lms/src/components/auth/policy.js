// Password policy, username derivation and storage helpers for the auth
// flows. The policy is the registration policy in lib/validation/register.js;
// `passwordAcceptable` asks that module directly, and policy.test.js checks
// that the per-rule checklist below agrees with it on every sample.

import { validateRegisterInput } from '@/lib/validation/register';
import { s } from './strings';

// Stand-in values that pass every other register rule, so only the field
// under test can fail.
const VALID_BASE = { username: 'policy-check', email: 'policy@example.test', fullName: '', phone: '' };

/** True when lib/validation/register.js accepts this password. */
export function passwordAcceptable(password) {
    return validateRegisterInput({ ...VALID_BASE, password: String(password ?? '') }).valid;
}

/** The checklist shown under the field (B8.6). `max` only appears when broken. */
export function passwordRules(password) {
    const value = String(password ?? '');
    const rules = [
        { id: 'length', label: s.rules.length, met: value.length >= 8 },
        { id: 'lettersAndDigits', label: s.rules.lettersAndDigits, met: /[A-Za-z]/.test(value) && /\d/.test(value) },
        { id: 'noSpaces', label: s.rules.noSpaces, met: value.length > 0 && !/\s/.test(value) },
    ];
    if (value.length > 72) rules.push({ id: 'maxLength', label: s.rules.maxLength, met: false });
    return rules;
}

/** First failing rule as a field error, or '' (same order as the server). */
export function passwordError(password) {
    const value = String(password ?? '');
    if (!value) return s.errors.passwordRequired;
    if (value.length < 8 || value.length > 72) return s.errors.passwordLength;
    if (/\s/.test(value)) return s.errors.passwordSpaces;
    if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return s.errors.passwordMix;
    return passwordAcceptable(value) ? '' : s.errors.passwordLength;
}

/** 0–3: อ่อน / ปานกลาง / ดี / แข็งแรง. Advisory only; the policy decides. */
export function passwordStrength(password) {
    const value = String(password ?? '');
    if (!passwordAcceptable(value)) return value.length >= 8 && /[A-Za-z]/.test(value) ? 1 : 0;
    let score = 1;
    if (value.length >= 12) score += 1;
    if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 0.5;
    if (/[^A-Za-z0-9]/.test(value)) score += 0.5;
    return Math.min(3, Math.floor(score));
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailError(email) {
    const value = String(email ?? '').trim();
    if (!value) return s.errors.emailRequired;
    if (value.length > 255 || !EMAIL_PATTERN.test(value)) return s.errors.emailInvalid;
    return '';
}

export function fullNameError(name) {
    const value = String(name ?? '').trim();
    if (!value) return s.errors.fullNameRequired;
    if (value.length < 2 || value.length > 100) return s.errors.fullNameLength;
    return '';
}

/**
 * The register API still requires a username (3–30 of A–Z a–z 0–9 . _ -),
 * but B7.3 has no username field. Derive one from the email's local part
 * plus a random suffix; people sign in with their email.
 */
export function deriveUsername(email, random = Math.random) {
    const local = String(email ?? '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const base = (local.length >= 3 ? local : `user${local}`).slice(0, 20);
    let suffix = '';
    for (let i = 0; i < 5; i += 1) suffix += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(random() * 32) % 32];
    return `${base}-${suffix}`;
}

/** "1:05", "0:42" for the resend button. */
export function formatCountdown(seconds) {
    const total = Math.max(0, Math.ceil(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Non-secret hand-offs between auth screens (never passwords or tokens).
const PENDING_EMAIL_KEY = 'gsu_pending_verify_email';
const AFTER_VERIFY_KEY = 'gsu_after_verify_next';

function storage(kind) {
    try {
        return typeof window === 'undefined' ? null : window[kind];
    } catch {
        return null;
    }
}

export const pendingEmail = {
    get: () => {
        try { return storage('sessionStorage')?.getItem(PENDING_EMAIL_KEY) || ''; } catch { return ''; }
    },
    set: (email) => {
        try { storage('sessionStorage')?.setItem(PENDING_EMAIL_KEY, String(email || '').slice(0, 255)); } catch { /* ignore */ }
    },
};

/** Where to go after the emailed verify link (opened later, maybe in a new tab). */
export const afterVerifyNext = {
    get: () => {
        try { return storage('localStorage')?.getItem(AFTER_VERIFY_KEY) || ''; } catch { return ''; }
    },
    set: (path) => {
        try {
            if (path) storage('localStorage')?.setItem(AFTER_VERIFY_KEY, path);
            else storage('localStorage')?.removeItem(AFTER_VERIFY_KEY);
        } catch { /* ignore */ }
    },
};
