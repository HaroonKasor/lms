// Pure rules for the profile pages (Jest-friendly, no React).
import { passwordAcceptable, passwordStrength } from '@/components/auth/policy';
import { p } from './strings';

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PREF_KEYS = ['courseReminders', 'newCourseAnnouncements', 'certificateIssued'];

/** PATCH /api/me/profile limits (docs/specs/phase2-account.md). */
export const FIELD_LIMITS = { firstName: 100, lastName: 100, displayName: 100, phone: 20, organization: 120, position: 120 };
export const REQUIRED_FIELDS = ['firstName', 'lastName'];
export const PROFILE_FIELDS = Object.keys(FIELD_LIMITS);

const label = (field) => p[field] || field;
// The editable display name is the learner's own (customDisplayName); `displayName` is the derived one.
const sourceOf = (field) => (field === 'displayName' ? 'customDisplayName' : field);

/** The editable values of a profile, trimmed strings. */
export function formFrom(profile) {
    return Object.fromEntries(PROFILE_FIELDS.map((field) => [field, String(profile?.[sourceOf(field)] ?? '')]));
}

/** Field → error text for the current form ({} when valid). */
export function validateProfile(form) {
    const errors = {};
    for (const field of PROFILE_FIELDS) {
        const value = String(form?.[field] ?? '').trim();
        if (REQUIRED_FIELDS.includes(field) && !value) errors[field] = p.required(label(field));
        else if (value.length > FIELD_LIMITS[field]) errors[field] = p.tooLong(label(field), FIELD_LIMITS[field]);
    }
    return errors;
}

/** Changed fields only, trimmed; empty optional fields become null. */
export function profileChanges(form, profile) {
    const out = {};
    for (const field of PROFILE_FIELDS) {
        const next = String(form?.[field] ?? '').trim();
        const before = String(profile?.[sourceOf(field)] ?? '').trim();
        if (next !== before) out[field] = next || (REQUIRED_FIELDS.includes(field) ? '' : null);
    }
    return out;
}

/** DELETE /api/me/auth/google errors → Thai. */
export function unlinkGoogleErrorText(result) {
    const code = result?.error?.code;
    if (code === 'PASSWORD_REQUIRED') return p.googleNeedsPassword;
    if (code === 'NOT_LINKED') return p.googleNotLinked;
    if (code === 'RATE_LIMITED' || Number(result?.status) === 429) return p.rateLimited;
    return result?.status === 0 || result?.status >= 500 ? result.error?.message || p.failed : p.failed;
}

/** First + last name: the display name shown when none of its own is set. */
export function displayNameOf(form, fallback = '') {
    return [form?.firstName, form?.lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ') || fallback;
}

/** Client check before upload; the server checks type, size and magic bytes again. */
export function avatarProblem(file) {
    if (!file) return null;
    if (!AVATAR_TYPES.includes(String(file.type || '').toLowerCase())) return p.avatarWrongType;
    if (Number(file.size) > AVATAR_MAX_BYTES) return p.avatarTooLarge;
    return null;
}

/** The avatar route answers legacy English strings; say them in Thai. */
const AVATAR_CODES = { AVATAR_REQUIRED: 'avatarFailed', AVATAR_TYPE: 'avatarWrongType', AVATAR_TOO_LARGE: 'avatarTooLarge', PAYLOAD_TOO_LARGE: 'avatarTooLarge', AVATAR_CONTENT: 'avatarMismatch', RATE_LIMITED: 'rateLimited' };

export function avatarErrorText(result) {
    const coded = AVATAR_CODES[result?.error?.code];
    if (coded) return p[coded];
    const raw = typeof result?.data?.error === 'string' ? result.data.error : result?.error?.message || '';
    if (/too large/i.test(raw) || Number(result?.status) === 413) return p.avatarTooLarge;
    if (/unsupported/i.test(raw)) return p.avatarWrongType;
    if (/does not match/i.test(raw)) return p.avatarMismatch;
    if (Number(result?.status) === 429) return p.rateLimited;
    return p.avatarFailed;
}

/**
 * The B9.4 checklist: the registration policy (length, letters + digits)
 * plus two checks this page can make itself.
 */
export function newPasswordRules(password, { email = '', current = '' } = {}) {
    const value = String(password ?? '');
    return [
        { id: 'length', label: p.rules.length, met: value.length >= 8 && value.length <= 72 },
        { id: 'mix', label: p.rules.mix, met: /[A-Za-z]/.test(value) && /\d/.test(value) },
        { id: 'notEmail', label: p.rules.notEmail, met: value.length > 0 && value.toLowerCase() !== String(email || '').trim().toLowerCase() },
        { id: 'notCurrent', label: p.rules.notCurrent, met: value.length > 0 && value !== String(current || '') },
    ];
}

export { passwordStrength };

/** Can "เปลี่ยนรหัสผ่าน" be sent? Field → error text ({} when it can). */
export function passwordFormErrors({ current, next, confirm }, { email = '' } = {}) {
    const errors = {};
    if (!current) errors.current = p.currentRequired;
    const rules = newPasswordRules(next, { email, current });
    if (!next || !rules.every((rule) => rule.met) || !passwordAcceptable(next)) errors.next = rules.find((rule) => !rule.met)?.label || p.rules.length;
    if (next && confirm !== next) errors.confirm = p.passwordMismatch;
    return errors;
}

/** Content-Disposition → a safe download name (falls back to our own). */
export function exportFileName(disposition, fallback = 'goskillup-data.json') {
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(disposition || ''));
    const name = match ? decodeURIComponent(match[1]).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() : '';
    return name && name.length <= 100 && name.endsWith('.json') ? name : fallback;
}

/** Close-account body: password accounts send {password}; Google-only types the phrase. */
export function closeAccountBody(authMethods, input) {
    const value = String(input ?? '');
    if (authMethods?.password) return value ? { password: value } : null;
    return value.trim() === p.closePhrase ? { confirmText: p.closePhrase } : null;
}
