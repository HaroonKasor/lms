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
import { POST as login } from './login/route';

const THAI = /[฀-๿]/;
const post = () => login(new Request('http://localhost', { method: 'POST' }));

beforeEach(() => {
    jest.clearAllMocks();
    readJsonBody.mockResolvedValue({ data: { username: 'closed', password: 'Valid1234' } });
    takeRateLimitToken.mockReturnValue({ allowed: true });
});

test('closed-account login with the right password returns 403 ACCOUNT_CLOSED in Thai', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ purgedAt: null, passwordHash: 'hash' });
    verifyPassword.mockResolvedValue(true);
    const response = await post();
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe('ACCOUNT_CLOSED');
    expect(body.error.message).toMatch(THAI);
});

test('closed-account login with a wrong password answers like any bad login (no status probe)', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ purgedAt: null, passwordHash: 'hash' });
    verifyPassword.mockResolvedValue(false);
    const response = await post();
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe('INVALID_CREDENTIALS');
});

test('a purged account is never reported as closed', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ purgedAt: new Date(), passwordHash: '!' });
    verifyPassword.mockResolvedValue(true);
    expect((await post()).status).toBe(401);
});

test('closed lookup matches closed (self-close and admin close, QA round 4), suspended and inactive, not trashed accounts', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await post();
    expect(prisma.user.findFirst.mock.calls[1][0].where).toEqual(expect.objectContaining({ status: { in: ['closed', 'suspended', 'inactive'] }, deletedAt: null }));
});

test('every login error is coded with a Thai message', async () => {
    readJsonBody.mockResolvedValueOnce({ data: { username: '', password: '' } });
    const missing = await post();
    expect(missing.status).toBe(400);
    takeRateLimitToken.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 60 });
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    prisma.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const unknown = await post();
    expect(unknown.status).toBe(401);
    prisma.user.findFirst.mockResolvedValueOnce({ id: 1, passwordHash: 'h', emailVerified: false });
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
