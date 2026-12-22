/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async () => 'hashed') }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    ensureUserRole: jest.fn(async () => undefined),
    getUserDisplayName: jest.fn(() => 'ผู้เรียน'),
}));
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn(async () => undefined) }));
jest.mock('@/lib/server/mailer', () => ({
    hasMailConfig: jest.fn(() => true),
    sendAccountExistsEmail: jest.fn(async () => undefined),
    sendEmailVerificationEmail: jest.fn(async () => undefined),
}));
jest.mock('@/lib/server/email-verification', () => ({
    getVerificationUrl: jest.fn(() => 'http://app.test/api/auth/verify-email?token=x'),
    issueVerificationToken: jest.fn(async () => ({ token: 't'.repeat(43) })),
    verifyEmailToken: jest.fn(),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/password-reset', () => ({
    consumePasswordResetToken: jest.fn(),
    cleanupPasswordResetTokens: jest.fn(async () => undefined),
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '127.0.0.1') }));

import prisma from '@/lib/prisma';
import { sendAccountExistsEmail, sendEmailVerificationEmail } from '@/lib/server/mailer';
import { issueVerificationToken, verifyEmailToken } from '@/lib/server/email-verification';
import { consumePasswordResetToken } from '@/lib/server/password-reset';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { hashPassword } from '@/lib/password';
import { POST as register } from './register/route';
import { POST as resetPassword } from './reset-password/route';
import { GET as verifyEmail } from './verify-email/route';
import { NextRequest } from 'next/server';

const THAI = /[฀-๿]/;
const json = (url, body) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const registerBody = (extra = {}) => ({ email: 'new@example.test', password: 'Pass1234', fullName: 'ผู้เรียน ใหม่', ...extra });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    jest.clearAllMocks();
    process.env.APP_URL = 'http://app.test';
    takeRateLimitToken.mockReturnValue({ allowed: true });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation(async (work) => work({
        user: { create: jest.fn(async ({ data }) => ({ id: 70n, username: data.username, email: data.email, profile: null })) },
    }));
});

describe('POST /api/auth/register', () => {
    test('username is optional: a unique one is generated from the email', async () => {
        const response = await register(json('http://localhost/api/auth/register', registerBody()));
        expect(response.status).toBe(200);
        const tx = await prisma.$transaction.mock.results[0].value;
        expect(tx).toBeDefined();
        const lookups = prisma.user.findUnique.mock.calls.map(([args]) => args.where);
        expect(lookups).toContainEqual({ email: 'new@example.test' });
        const usernameLookup = lookups.find((where) => where.username);
        expect(usernameLookup.username).toMatch(/^new-[a-z2-9]{6}$/);
    });

    test('a sent username keeps the old behaviour: used as-is, 409 USERNAME_TAKEN when taken', async () => {
        prisma.user.findUnique.mockImplementation(async ({ where }) => (where.username === 'taken_name' ? { id: 5n } : null));
        const response = await register(json('http://localhost/api/auth/register', registerBody({ username: 'taken_name' })));
        expect(response.status).toBe(409);
        const body = await response.json();
        expect(body.error).toEqual({ code: 'USERNAME_TAKEN', message: expect.stringMatching(THAI), field: 'username' });
    });

    test('a duplicate email gets exactly the new-account response and the owner is emailed', async () => {
        const fresh = await register(json('http://localhost/api/auth/register', registerBody()));
        const freshBody = await fresh.json();
        jest.clearAllMocks();
        takeRateLimitToken.mockReturnValue({ allowed: true });
        prisma.user.findUnique.mockImplementation(async ({ where }) => (where.email ? { id: 9n, email: 'new@example.test', username: 'old', status: 'active', deletedAt: null, emailVerified: true, profile: null } : null));
        const duplicate = await register(json('http://localhost/api/auth/register', registerBody()));
        expect(duplicate.status).toBe(fresh.status);
        expect(await duplicate.json()).toEqual(freshBody);
        expect(freshBody).toEqual({ success: true, verificationRequired: true });
        expect(hashPassword).toHaveBeenCalled();
        await flush();
        expect(sendAccountExistsEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'new@example.test', loginUrl: 'http://app.test/login', resetUrl: 'http://app.test/forgot-password' }));
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('a duplicate unverified email gets a fresh verification link instead', async () => {
        prisma.user.findUnique.mockImplementation(async ({ where }) => (where.email ? { id: 9n, email: 'new@example.test', username: 'old', status: 'active', deletedAt: null, emailVerified: false, profile: null } : null));
        expect((await register(json('http://localhost/api/auth/register', registerBody()))).status).toBe(200);
        await flush();
        expect(issueVerificationToken).toHaveBeenCalledWith(9n);
        expect(sendEmailVerificationEmail).toHaveBeenCalled();
        expect(sendAccountExistsEmail).not.toHaveBeenCalled();
    });

    test('mail to an existing address is rate limited per address, the response is unchanged', async () => {
        prisma.user.findUnique.mockImplementation(async ({ where }) => (where.email ? { id: 9n, email: 'new@example.test', username: 'old', status: 'active', deletedAt: null, emailVerified: true, profile: null } : null));
        takeRateLimitToken.mockReturnValue({ allowed: false, retryAfterSeconds: 100 });
        const response = await register(json('http://localhost/api/auth/register', registerBody()));
        expect(response.status).toBe(200);
        await flush();
        expect(sendAccountExistsEmail).not.toHaveBeenCalled();
        expect(takeRateLimitToken).toHaveBeenCalledWith(expect.objectContaining({ key: 'register-existing:new@example.test' }));
    });

    test('a race on the email unique index still answers success', async () => {
        prisma.$transaction.mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed on the constraint: `uq_users_email`'), { code: 'P2002', meta: { target: 'uq_users_email' } }));
        const response = await register(json('http://localhost/api/auth/register', registerBody()));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, verificationRequired: true });
    });

    test('QA round 5 R5-6: new and existing emails run the same steps before the response (OWASP: no quick exit)', async () => {
        const owner = { id: 9n, email: 'new@example.test', username: 'old', status: 'active', deletedAt: null, emailVerified: true, profile: null };
        const steps = async (existing) => {
            jest.clearAllMocks();
            takeRateLimitToken.mockReturnValue({ allowed: true });
            prisma.user.findUnique.mockImplementation(async ({ where }) => (existing && where.email ? owner : null));
            const response = await register(json('http://localhost/api/auth/register', registerBody()));
            return { status: response.status, body: await response.json(), hashes: hashPassword.mock.calls.length, lookups: prisma.user.findUnique.mock.calls.slice(0, 2).map(([args]) => Object.keys(args.where)[0]) }; // the shared steps; the path-specific one follows in the background
        };
        const fresh = await steps(false);
        const duplicate = await steps(true);
        expect(duplicate).toEqual(fresh);
        expect(fresh.lookups[0]).toBe('email');
        expect(fresh.lookups).toContain('username');
    });

    test('a taken requested username is 409 on both paths (the same steps run for an existing email)', async () => {
        prisma.user.findUnique.mockImplementation(async ({ where }) => (where.username === 'taken_name' ? { id: 5n } : where.email ? { id: 9n } : null));
        expect((await register(json('http://localhost/api/auth/register', registerBody({ username: 'taken_name' })))).status).toBe(409);
    });

    test('the account write finishes after the response: a slow create does not delay it', async () => {
        let release;
        prisma.$transaction.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
        const response = await register(json('http://localhost/api/auth/register', registerBody()));
        expect(response.status).toBe(200);
        expect(sendEmailVerificationEmail).not.toHaveBeenCalled();
        release({ id: 71n, username: 'u', email: 'new@example.test', profile: null });
        await flush(); await flush();
        expect(issueVerificationToken).toHaveBeenCalledWith(71n);
    });

    test('validation errors are coded, carry the field and a Thai message', async () => {
        const response = await register(json('http://localhost/api/auth/register', registerBody({ password: 'abcdefgh' })));
        expect(response.status).toBe(400);
        expect((await response.json()).error).toEqual({ code: 'INVALID_PASSWORD', field: 'password', message: 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข' });
        expect(hashPassword).not.toHaveBeenCalled();
    });
});

describe('POST /api/auth/reset-password', () => {
    test.each([
        ['', 'กรอกรหัสผ่าน'],
        ['abc12', 'รหัสผ่านต้องยาว 8–72 ตัวอักษร'],
        ['abcd 1234', 'รหัสผ่านต้องไม่มีช่องว่าง'],
        ['abcdefgh', 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข'],
        ['a1'.repeat(37), 'รหัสผ่านต้องยาว 8–72 ตัวอักษร'],
    ])('applies the register policy to %p without consuming the token', async (password, message) => {
        const response = await resetPassword(json('http://localhost/api/auth/reset-password', { token: 'x'.repeat(43), password }));
        expect(response.status).toBe(400);
        expect((await response.json()).error).toEqual({ code: 'INVALID_PASSWORD', field: 'password', message });
        expect(consumePasswordResetToken).not.toHaveBeenCalled();
    });

    test('mismatched confirmation is a field error', async () => {
        const response = await resetPassword(json('http://localhost/api/auth/reset-password', { token: 'x'.repeat(43), password: 'Pass1234', confirmPassword: 'Pass12345' }));
        expect((await response.json()).error).toMatchObject({ code: 'PASSWORD_MISMATCH', field: 'confirmPassword' });
    });

    test('a bad or used link is INVALID_RESET_TOKEN in Thai', async () => {
        consumePasswordResetToken.mockResolvedValue(null);
        const response = await resetPassword(json('http://localhost/api/auth/reset-password', { token: 'x'.repeat(43), password: 'Pass1234' }));
        expect(response.status).toBe(400);
        const body = await response.json();
        expect(body.error.code).toBe('INVALID_RESET_TOKEN');
        expect(body.error.message).toMatch(THAI);
    });

    test('a valid link resets the password and bumps the token version', async () => {
        consumePasswordResetToken.mockResolvedValue({ userId: 7 });
        prisma.user.findUnique.mockResolvedValue({ id: 7n, status: 'active', deletedAt: null });
        const response = await resetPassword(json('http://localhost/api/auth/reset-password', { token: 'x'.repeat(43), password: 'Pass1234' }));
        expect(response.status).toBe(200);
        expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { passwordHash: 'hashed', passwordSetAt: expect.any(Date), tokenVersion: { increment: 1 } } }));
    });
});

describe('GET /api/auth/verify-email', () => {
    const visit = (token, headers = {}) => verifyEmail(new NextRequest(`http://localhost/api/auth/verify-email?token=${token}`, { headers }));

    test.each(['ok', 'expired', 'invalid'])('redirects with status=%s', async (status) => {
        verifyEmailToken.mockResolvedValue(status);
        const response = await visit('a'.repeat(43));
        expect(response.status).toBe(303);
        expect(new URL(response.headers.get('location')).searchParams.get('status')).toBe(status);
    });

    test('a malformed token is invalid without a database call', async () => {
        const response = await visit('short');
        expect(new URL(response.headers.get('location')).searchParams.get('status')).toBe('invalid');
        expect(verifyEmailToken).not.toHaveBeenCalled();
    });

    test('JSON callers get distinct codes for expired and invalid, both in Thai', async () => {
        verifyEmailToken.mockResolvedValueOnce('expired').mockResolvedValueOnce('invalid');
        const expired = await (await visit('a'.repeat(43), { accept: 'application/json' })).json();
        const invalid = await (await visit('a'.repeat(43), { accept: 'application/json' })).json();
        expect(expired.error.code).toBe('VERIFICATION_TOKEN_EXPIRED');
        expect(invalid.error.code).toBe('INVALID_VERIFICATION_TOKEN');
        expect(expired.error.message).toMatch(THAI);
        expect(invalid.error.message).toMatch(THAI);
    });
});
