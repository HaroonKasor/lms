/** @jest-environment node */
// QA round 2 F2 (equal timing), F3 (race-safe, retried create; token after), F17 (strict types).

jest.mock('@/lib/prisma', () => {
    const db = { user: { findUnique: jest.fn(), create: jest.fn() }, $transaction: jest.fn() };
    return { __esModule: true, default: db };
});
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async () => 'hashed') }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1), ensureUserRole: jest.fn(async () => null), getUserDisplayName: jest.fn(() => 'ผู้เรียน'),
}));
jest.mock('@/lib/server/notifications', () => ({ createNotification: jest.fn(async () => null) }));
jest.mock('@/lib/server/mailer', () => ({
    hasMailConfig: jest.fn(() => true), sendAccountExistsEmail: jest.fn(), sendEmailVerificationEmail: jest.fn(async () => null),
}));
jest.mock('@/lib/server/email-verification', () => ({ issueVerificationToken: jest.fn(), getVerificationUrl: jest.fn(() => 'http://localhost/verify-email?token=t') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/username', () => ({ generateUniqueUsername: jest.fn(async () => 'new-user') }));

import prisma from '@/lib/prisma';
import { sendAccountExistsEmail } from '@/lib/server/mailer';
import { issueVerificationToken } from '@/lib/server/email-verification';
import { POST } from './route';

const FLOOR = 120;
const register = (body) => POST(new Request('http://localhost/api/auth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
const valid = { email: 'new@example.test', password: 'Passw0rd!x', fullName: 'ผู้เรียน ใหม่' };

const originalEnv = { floor: process.env.REGISTER_MIN_RESPONSE_MS, appUrl: process.env.APP_URL };
beforeAll(() => { process.env.REGISTER_MIN_RESPONSE_MS = String(FLOOR); });
afterAll(() => {
    if (originalEnv.floor === undefined) delete process.env.REGISTER_MIN_RESPONSE_MS; else process.env.REGISTER_MIN_RESPONSE_MS = originalEnv.floor;
    if (originalEnv.appUrl === undefined) delete process.env.APP_URL; else process.env.APP_URL = originalEnv.appUrl;
});

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
    prisma.user.create.mockResolvedValue({ id: 50n, username: 'new-user', email: valid.email, profile: null });
    issueVerificationToken.mockResolvedValue({ token: 't' });
});

async function timed(body) {
    const started = Date.now();
    const response = await register(body);
    return { response, elapsed: Date.now() - started, json: await response.json() };
}

test('F2: a new email and an existing email get the same body, both held to the time floor', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const fresh = await timed(valid);

    // Existing email: the "already registered" mail never resolves, and the
    // response must not wait for it.
    sendAccountExistsEmail.mockImplementation(() => new Promise(() => {}));
    prisma.user.findUnique.mockImplementation(async ({ where, select }) => (where.email && select.id && !select.status
        ? { id: 9n }
        : { id: 9n, email: valid.email, username: 'old', status: 'active', deletedAt: null, emailVerified: true, profile: null }));
    process.env.APP_URL = 'http://localhost:3000';
    const existing = await timed(valid);

    expect(fresh.response.status).toBe(200);
    expect(existing.response.status).toBe(200);
    expect(existing.json).toEqual(fresh.json);
    expect(fresh.elapsed).toBeGreaterThanOrEqual(FLOOR - 5);
    expect(existing.elapsed).toBeGreaterThanOrEqual(FLOOR - 5);
    expect(existing.elapsed).toBeLessThan(FLOOR + 400);
});

test('F3: a deadlocked create is retried and the account still gets a verification token', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const deadlock = Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' });
    prisma.$transaction.mockRejectedValueOnce(deadlock).mockImplementation(async (work) => work(prisma));
    const { response } = await timed(valid);
    expect(response.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setImmediate(resolve));
    expect(issueVerificationToken).toHaveBeenCalledWith(50n);
});

test('F3: losing the email race is the same accepted response, never a 500', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockRejectedValue(Object.assign(new Error('Unique constraint failed on the fields: (`email`)'), { code: 'P2002', meta: { target: ['email'] } }));
    const { response, json } = await timed(valid);
    expect(response.status).toBe(200);
    expect(json).toEqual({ success: true, verificationRequired: true });
});

test.each([
    [{ ...valid, username: ['abc'] }, 'INVALID_USERNAME', 'username'],
    [{ ...valid, email: ['new@example.test'] }, 'INVALID_EMAIL', 'email'],
    [{ ...valid, password: 12345678 }, 'INVALID_PASSWORD', 'password'],
    [{ ...valid, fullName: { first: 'x' } }, 'INVALID_FULL_NAME', 'fullName'],
])('F17: %j is refused with %s and nothing is read or written', async (body, code, field) => {
    const response = await register(body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.objectContaining({ code, field }));
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('registration clears a prior session on every cookie scope', async () => {
    jest.replaceProperty(process, 'env', {
        ...process.env, NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://learn.example.test',
    });
    try {
        const response = await POST(new Request('https://learn.example.test/api/auth/register', {
            method: 'POST',
            headers: { 'content-type': 'application/json', host: 'learn.example.test' },
            body: JSON.stringify(valid),
        }));
        expect(response.status).toBe(200);
        const cookies = response.headers.getSetCookie();
        expect(cookies.map((cookie) => /; Domain=([^;]+)/.exec(cookie)?.[1] ?? null))
            .toEqual([null, 'learn.example.test', '.learn.example.test', 'example.test', '.example.test']);
        expect(cookies.every((cookie) => /^lms_session=;/.test(cookie) && /Max-Age=0/.test(cookie) && /; Secure/.test(cookie))).toBe(true);
    } finally {
        jest.restoreAllMocks();
    }
});
