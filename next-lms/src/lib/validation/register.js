const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[A-Za-z0-9._-]{3,30}$/;
const PHONE_REGEX = /^\d{8,20}$/;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;
const EMAIL_MAX_LENGTH = 255;

function normalizeString(value) {
    return String(value ?? '').trim();
}

// Each failure keeps the legacy English `error` (older clients map it) and
// adds the coded form used by api-errors.md: { code, field, message (Thai) }.
function failure(code, field, error, message) {
    return { valid: false, error, code, field, message };
}

export function sanitizeRegisterInput(raw = {}) {
    return {
        username: normalizeString(raw?.username),
        email: normalizeString(raw?.email).toLowerCase(),
        password: String(raw?.password ?? ''),
        fullName: normalizeString(raw?.fullName),
        phone: normalizeString(raw?.phone),
    };
}

/**
 * The one password policy (register, reset, change). Returns null when the
 * password is acceptable, else a coded failure with `field` = the given name.
 */
export function checkPasswordPolicy(password, field = 'password') {
    const value = String(password ?? '');
    if (!value) return failure('INVALID_PASSWORD', field, 'Password is required', 'กรอกรหัสผ่าน');
    if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
        return failure('INVALID_PASSWORD', field, `Password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`, `รหัสผ่านต้องยาว ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} ตัวอักษร`);
    }
    if (/\s/.test(value)) return failure('INVALID_PASSWORD', field, 'Password must not contain spaces', 'รหัสผ่านต้องไม่มีช่องว่าง');
    if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
        return failure('INVALID_PASSWORD', field, 'Password must contain both letters and numbers', 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
    }
    return null;
}

/**
 * Register input rules. `username` is optional (B7.3 has no username field;
 * the route generates one); when present it must match USERNAME_REGEX.
 */
export function validateRegisterInput(input = {}) {
    const data = sanitizeRegisterInput(input);

    if (data.username && !USERNAME_REGEX.test(data.username)) {
        return failure(
            'INVALID_USERNAME',
            'username',
            'Username must be 3-30 characters and can contain only letters, numbers, dot (.), underscore (_), or hyphen (-)',
            'ชื่อผู้ใช้ต้องยาว 3–30 ตัวอักษร และใช้ได้เฉพาะ A–Z a–z 0–9 . _ -',
        );
    }

    if (!data.email) return failure('INVALID_EMAIL', 'email', 'Email is required', 'กรอกอีเมล');
    if (data.email.length > EMAIL_MAX_LENGTH || !EMAIL_REGEX.test(data.email)) {
        return failure('INVALID_EMAIL', 'email', 'Invalid email format', 'รูปแบบอีเมลไม่ถูกต้อง');
    }

    const password = checkPasswordPolicy(data.password);
    if (password) return password;

    if (data.fullName && (data.fullName.length < 2 || data.fullName.length > 100)) {
        return failure('INVALID_FULL_NAME', 'fullName', 'Full name must be between 2 and 100 characters', 'ชื่อ-นามสกุลต้องยาว 2–100 ตัวอักษร');
    }

    if (data.phone && !PHONE_REGEX.test(data.phone)) {
        return failure('INVALID_PHONE', 'phone', 'Phone number must contain digits only (8-20 digits)', 'เบอร์โทรต้องเป็นตัวเลข 8–20 หลัก');
    }

    return { valid: true, error: '' };
}

/** Shared username rule (register and admin user forms; QA round 4 R4-4). Returns a failure or null. */
export function checkUsername(value, field = 'username') {
    if (typeof value !== 'string' || !USERNAME_REGEX.test(value.trim())) {
        return failure('INVALID_USERNAME', field, 'Username must be 3-30 letters, digits, dots, underscores or hyphens', 'ชื่อผู้ใช้ต้องเป็นตัวอักษรอังกฤษ ตัวเลข . _ - ยาว 3–30 ตัว');
    }
    return null;
}

/** Shared email rule (register and admin user forms; QA round 4 R4-4). Returns a failure or null. */
export function checkEmail(value, field = 'email') {
    if (typeof value !== 'string') return failure('INVALID_EMAIL', field, 'Invalid email format', 'รูปแบบอีเมลไม่ถูกต้อง');
    const email = value.trim();
    if (!email || email.length > EMAIL_MAX_LENGTH || !EMAIL_REGEX.test(email)) return failure('INVALID_EMAIL', field, 'Invalid email format', 'รูปแบบอีเมลไม่ถูกต้อง');
    return null;
}
