/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { user: { findFirst: jest.fn() } },
}));
jest.mock('@/lib/password', () => ({ verifyPassword: jest.fn() }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '127.0.0.1') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })), clearRateLimitKey: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)) }));

import prisma from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { resetLoginBackoff } from '@/lib/server/login-backoff';
import { POST as login } from './login/route';

const THAI = /[฀-๿]/;
const post = () => login(new Request('http://localhost', { method: 'POST' }));

beforeEach(() => {
    jest.clearAllMocks();
    resetLoginBackoff();
    prisma.user.findFirst.mockReset().mockResolvedValue(null);
    verifyPassword.mockReset().mockResolvedValue(false);
    readJsonBody.mockResolvedValue({ data: { username: 'closed', password: 'Valid1234' } });
    takeRateLimitToken.mockReturnValue({ allowed: true });
});

test('closed-account login with the right password returns 403 ACCOUNT_CLOSED in Thai', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({ id: 1, status: 'closed', purgedAt: null, passwordHash: 'hash' });
    verifyPassword.mockResolvedValue(true);
    const response = await post();
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe('ACCOUNT_CLOSED');
    expect(body.error.message).toMatch(THAI);
    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(verifyPassword).toHaveBeenCalledWith(expect.any(String), 'hash');
});

test('closed-account login with a wrong password answers like any bad login (no status probe)', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({ id: 1, status: 'closed', purgedAt: null, passwordHash: 'hash' });
    verifyPassword.mockResolvedValue(false);
    const response = await post();
    expect(response.status).toBe(401);
    expect(verifyPassword).toHaveBeenCalledWith(expect.any(String), 'hash');
    const body = await response.json();
    expect(body.error.code).toBe('INVALID_CREDENTIALS');

    prisma.user.findFirst.mockResolvedValueOnce(null);
    const unknown = await post();
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual(body);
});

test('a purged account is never reported as closed', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({ id: 1, status: 'closed', purgedAt: new Date(), passwordHash: '!' });
    verifyPassword.mockResolvedValue(true);
    const response = await post();
    expect(response.status).toBe(401);
    expect(verifyPassword).toHaveBeenCalledWith(expect.any(String), null);
    const body = await response.json();
    expect(body.error.code).toBe('INVALID_CREDENTIALS');

    prisma.user.findFirst.mockResolvedValueOnce(null);
    const unknown = await post();
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual(body);
});

test('closed lookup matches closed (self-close and admin close, QA round 4), suspended and inactive, not trashed accounts', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null);
    await post();
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: {
            OR: [{ username: 'closed' }, { email: 'closed' }],
            AND: [{
                OR: [
                    { status: 'active' },
                    { status: { in: ['closed', 'suspended', 'inactive'] }, deletedAt: null },
                ],
            }],
        },
        orderBy: { status: 'asc' },
        select: expect.objectContaining({ status: true, purgedAt: true, passwordHash: true }),
    }));
});

test('every login error is coded with a Thai message', async () => {
    readJsonBody.mockResolvedValueOnce({ data: { username: '', password: '' } });
    const missing = await post();
    expect(missing.status).toBe(400);
    takeRateLimitToken.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 60 });
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    prisma.user.findFirst.mockResolvedValueOnce(null);
    const unknown = await post();
    expect(unknown.status).toBe(401);
    prisma.user.findFirst.mockResolvedValueOnce({ id: 1, status: 'active', passwordHash: 'h', emailVerified: false });
    verifyPassword.mockResolvedValueOnce(true);
    const unverified = await post();
    expect(unverified.status).toBe(403);
    for (const response of [missing, limited, unknown, unverified]) {
        const body = await response.json();
        expect(typeof body.error.code).toBe('string');
        expect(body.error.message).toMatch(THAI);
    }
});

test('non-string credentials are rejected before any lookup', async () => {
    readJsonBody.mockResolvedValueOnce({ data: { username: { $ne: '' }, password: ['x'] } });
    expect((await post()).status).toBe(400);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
});
