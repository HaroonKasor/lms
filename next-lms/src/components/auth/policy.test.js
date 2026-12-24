import { validateRegisterInput } from '@/lib/validation/register';
import { deriveUsername, emailError, formatCountdown, fullNameError, passwordAcceptable, passwordError, passwordRules, passwordStrength } from './policy';
import { emailRequestFailure, googleErrorMessage, loginFailure, registerFailure, resetFailure, waitText } from './errors';
import { en } from './strings';
import { postAuthNext, safeNextPath } from './safeNext';

const SAMPLES = [
    '', 'a', 'abcdefg', 'abcdefgh', '12345678', 'abcd1234', 'Abcd1234', 'abcd 1234', ' abcd1234', 'abcd1234\t',
    'ผ่านแล้ว1234', 'abcdefghijk9', 'a1'.repeat(36), `${'a1'.repeat(36)}x`, 'A1!@#$%^&*', '!!!!!!!!1a', 'A'.repeat(7) + '1',
];

describe('password policy = lib/validation/register.js', () => {
    it.each(SAMPLES)('checklist and field error agree with the register validator for %p', (pw) => {
        const server = validateRegisterInput({ username: 'abc', email: 'a@b.co', password: pw }).valid;
        expect(passwordAcceptable(pw)).toBe(server);
        expect(passwordRules(pw).every((rule) => rule.met)).toBe(server);
        expect(passwordError(pw) === '').toBe(server);
    });

    it('reset policy messages, in the server order', () => {
        expect(passwordError('')).toBe('กรอกรหัสผ่าน');
        expect(passwordError('abc12')).toBe('รหัสผ่านต้องยาว 8–72 ตัวอักษร');
        expect(passwordError('a1'.repeat(37))).toBe('รหัสผ่านต้องยาว 8–72 ตัวอักษร');
        expect(passwordError('abcd 1234')).toBe('รหัสผ่านต้องไม่มีช่องว่าง');
        expect(passwordError('abcdefgh')).toBe('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
        expect(passwordError('12345678')).toBe('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
        expect(passwordError('abcd1234')).toBe('');
    });

    it('checklist labels match B8.6 and the over-length rule only shows when broken', () => {
        expect(passwordRules('abcd1234').map((r) => r.label)).toEqual(['อย่างน้อย 8 ตัวอักษร', 'มีทั้งตัวอักษรและตัวเลข', 'ไม่มีช่องว่าง']);
        expect(passwordRules('a1'.repeat(37)).map((r) => r.id)).toContain('maxLength');
    });

    it('strength is advisory: weak until the policy passes', () => {
        expect(passwordStrength('abc')).toBe(0);
        expect(passwordStrength('abcdefgh')).toBe(1);
        expect(passwordStrength('abcd1234')).toBe(1);
        expect(passwordStrength('abcd1234efgh')).toBe(2);
        expect(passwordStrength('Abcd1234!efgh')).toBe(3);
    });
});

describe('other field rules', () => {
    it('email and full name', () => {
        expect(emailError('')).toBe('กรอกอีเมล');
        expect(emailError('nope')).toMatch(/รูปแบบอีเมล/);
        expect(emailError(`${'a'.repeat(250)}@b.com`)).toMatch(/รูปแบบอีเมล/);
        expect(emailError(' person@example.test ')).toBe('');
        expect(fullNameError('')).toBe('กรอกชื่อ-นามสกุล');
        expect(fullNameError('ก')).toMatch(/2–100/);
        expect(fullNameError('สมชาย ใจดี')).toBe('');
    });

    it('derived usernames always pass the register username rule', () => {
        for (const email of ['napatsorn.m@gmail.com', 'ก@x.co', 'a@b.co', 'x'.repeat(80) + '@y.co', 'A.B_C-D+tag@x.co', '@x.co', '']) {
            const username = deriveUsername(email);
            expect(username).toMatch(/^[A-Za-z0-9._-]{3,30}$/);
            expect(validateRegisterInput({ username, email: 'a@b.co', password: 'abcd1234' }).valid).toBe(true);
        }
        expect(deriveUsername('a@b.co', () => 0)).not.toBe(deriveUsername('a@b.co', () => 0.5));
    });

    it('countdown text', () => {
        expect(formatCountdown(42)).toBe('0:42');
        expect(formatCountdown(65)).toBe('1:05');
        expect(formatCountdown(-3)).toBe('0:00');
    });
});

describe('next validation matrix (login, register, Google start, after verify)', () => {
    it.each([
        ['/courses/46?enroll=1', '/courses/46?enroll=1'],
        ['/dashboard', '/dashboard'],
        ['//evil.example', null],
        ['/\\evil.example', null],
        ['/%2F%2Fevil.example', null],
        ['https://evil.example', null],
        ['javascript:alert(1)', null],
        ['/login?next=/x', null],
        ['/register', null],
        ['/verify-email?status=ok', null],
        ['/welcome', null],
        ['/reset-password?token=abc', null],
        ['', null],
    ])('postAuthNext(%p) → %p', (raw, expected) => {
        expect(postAuthNext(raw)).toBe(expected);
    });

    it('shares one validator with the course page', () => {
        expect(safeNextPath('/courses/46')).toBe('/courses/46');
        expect(safeNextPath('//evil')).toBeNull();
    });
});

describe('error code mapping', () => {
    it('login: one generic message for wrong credentials, own messages for the rest', () => {
        const neutral = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”';
        expect(loginFailure({ status: 401, error: { code: 'INVALID_CREDENTIALS', message: 'ignored' } })).toEqual({ message: neutral });
        expect(loginFailure({ status: 401, error: { code: 'UNAUTHORIZED' } }).message).toBe(neutral);
        expect(loginFailure({ status: 403, error: { code: 'FORBIDDEN' } }).message).toBe(neutral);
        expect(neutral).not.toMatch(/ล็อก|ระงับ|ไม่พบ|locked/i);
        expect(en.errors.invalidCredentials).toMatch(/^Incorrect username or password\./);
        expect(en.errors.invalidCredentials).not.toMatch(/lock|exist|failed/i);
        expect(loginFailure({ status: 403, error: { code: 'EMAIL_NOT_VERIFIED' } })).toEqual(expect.objectContaining({ kind: 'unverified' }));
        expect(loginFailure({ status: 403, error: { code: 'ACCOUNT_CLOSED' } })).toEqual({ kind: 'closed', message: 'บัญชีนี้ถูกปิดแล้ว ติดต่อผู้ดูแลระบบถ้าต้องการเปิดใช้อีกครั้ง' });
        expect(loginFailure({ status: 429, error: { code: 'RATE_LIMITED', retryAfter: 125 } }).message).toBe('มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก ลองใหม่ได้ในอีก 3 นาที');
        expect(loginFailure({ status: 429, error: { code: 'RATE_LIMITED', retryAfter: 40 } }).message).toBe('มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก ลองใหม่ได้ในอีก 40 วินาที');
        const busy = loginFailure({ status: 429, error: { code: 'RATE_LIMITED' } });
        expect(busy).toEqual({ message: 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่', kind: 'rate' });
        expect(busy.message).not.toMatch(/ไม่สำเร็จ|ผิดพลาด|ไม่ถูกต้อง/);
        expect(en.errors.loginNetworkBusy).not.toMatch(/fail/i);
        expect(loginFailure({ status: 400, error: { code: 'HTTP_400' } }).message).toBe('กรอกอีเมลและรหัสผ่าน');
        expect(loginFailure({ status: 0, error: { code: 'NETWORK_ERROR', message: 'เชื่อมต่อไม่ได้' } }).message).toBe('เชื่อมต่อไม่ได้');
        expect(loginFailure({ status: 500, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }).message).toBe('ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง');
        expect(waitText(0)).toBe('');
    });

    it('register: legacy English and coded errors land on the right field', () => {
        const legacy = (text, status = 400) => registerFailure({ status, data: { error: text }, error: { code: `HTTP_${status}`, message: text } });
        expect(legacy('Email already registered', 409)).toEqual({ field: 'email', message: expect.stringContaining('มีบัญชีแล้ว') });
        expect(legacy('Username already taken', 409)).toEqual({ retryUsername: true });
        expect(legacy('Invalid email format')).toEqual({ field: 'email', message: expect.stringContaining('รูปแบบอีเมล') });
        expect(legacy('Password must be 8-72 characters')).toEqual({ field: 'password', message: 'รหัสผ่านต้องยาว 8–72 ตัวอักษร' });
        expect(legacy('Password must not contain spaces')).toEqual({ field: 'password', message: 'รหัสผ่านต้องไม่มีช่องว่าง' });
        expect(legacy('Password must contain both letters and numbers')).toEqual({ field: 'password', message: 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข' });
        expect(legacy('Full name must be between 2 and 100 characters')).toEqual({ field: 'fullName', message: 'ชื่อ-นามสกุลยาว 2–100 ตัวอักษร' });
        expect(registerFailure({ status: 400, data: { error: { code: 'INVALID_EMAIL', field: 'email' } } })).toEqual({ field: 'email', message: expect.any(String) });
        expect(registerFailure({ status: 500, data: { error: { code: 'EMAIL_DELIVERY_UNAVAILABLE' } } }).kind).toBe('delivery');
        expect(registerFailure({ status: 429, error: { retryAfter: 600 } }).message).toContain('10 นาที');
        expect(legacy('Something new')).toEqual({ message: 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง' });
    });

    it('forgot / resend: the same answer for every email; only bad format and rate limit differ', () => {
        expect(emailRequestFailure({ status: 400 })).toEqual({ field: 'email', message: expect.stringContaining('รูปแบบอีเมล') });
        expect(emailRequestFailure({ status: 429, error: { retryAfter: 90 } })).toEqual({ message: 'ลองบ่อยเกินไป ลองใหม่ได้ในอีก 2 นาที', retryAfter: 90 });
    });

    it('reset: a dead link becomes the bad-link state; password problems go to the field', () => {
        expect(resetFailure({ status: 400, data: { error: 'Invalid or expired reset link' } }).kind).toBe('badLink');
        expect(resetFailure({ status: 400, data: { error: 'User account is not available' } }).kind).toBe('badLink');
        expect(resetFailure({ status: 400, data: { error: 'Password must be at least 8 characters' } }).field).toBe('password');
        expect(resetFailure({ status: 500, data: { error: 'Internal server error' } }).message).toBe('ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง');
    });

    it('Google redirect errors', () => {
        expect(googleErrorMessage('google_identity_conflict')).toContain('บัญชีอื่น');
        expect(googleErrorMessage('google_token_exchange_failed')).toBe('เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง');
        expect(googleErrorMessage('')).toBe('');
    });
});
