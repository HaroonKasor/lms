/** @jest-environment node */
// Security review M1: rotating X-Forwarded-For no longer mints fresh limiter
// buckets, and an account is backed off after repeated failures from any IP.
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findFirst: jest.fn(), update: jest.fn(async () => ({})) } } }));
jest.mock('@/lib/password', () => ({ verifyPassword: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    getUserDisplayName: jest.fn((u) => u.username),
    listUserRoleCodes: jest.fn(async () => ['LEARNER']),
    mapRoleCodesToSessionRole: jest.fn(() => 'learner'),
}));
jest.mock('@/lib/server/login-events', () => ({ recordLoginEvent: jest.fn(async () => null) }));
jest.mock('@/lib/server/session-revocation', () => ({ isSessionRevoked: jest.fn(async () => false) }));

import prisma from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import { resetLoginBackoff } from '@/lib/server/login-backoff';
import { POST as login } from './route';

const USER = { id: 7, username: 'qa-bf-victim', email: 'qa-bf-victim@example.test', passwordHash: 'hash', tokenVersion: 0, status: 'active', emailVerified: true, profile: null };
let ip = 0;
const attempt = (username, password, xff = `198.51.100.${(ip += 1) % 250}`) => login(new Request('http://localhost/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff }, body: JSON.stringify({ username, password }),
}));

beforeEach(() => {
    jest.clearAllMocks();
    resetLoginBackoff();
    delete process.env.TRUSTED_PROXY_HOPS;
    process.env.SESSION_SECRET = 'phase7-login-backoff-secret-long-enough';
    prisma.user.findFirst.mockImplementation(async ({ where }) => (where.status === 'active' && JSON.stringify(where).includes('qa-bf-victim') ? USER : null));
});

test('failures from rotating IPs back the account off with a coded 429 and Retry-After', async () => {
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 5; i += 1) expect((await attempt('qa-bf-victim', `wrong-${i}`)).status).toBe(401);
    const blocked = await attempt('qa-bf-victim', 'wrong-6');
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe('LOGIN_BACKOFF');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    // Even the right password waits during the back-off (otherwise guessing continues).
    verifyPassword.mockResolvedValue(true);
    expect((await attempt('qa-bf-victim', 'right')).status).toBe(429);
    expect(verifyPassword).toHaveBeenCalledTimes(5);
});

test('unknown usernames are backed off the same way (no account enumeration)', async () => {
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 5; i += 1) expect((await attempt('qa-bf-nobody', 'x')).status).toBe(401);
    expect((await attempt('qa-bf-nobody', 'x')).status).toBe(429);
});

test('without a trusted proxy, 11 attempts with 11 different X-Forwarded-For values still hit the IP+username limit', async () => {
    verifyPassword.mockResolvedValue(false);
    const codes = [];
    for (let i = 0; i < 11; i += 1) {
        const response = await attempt('qa-bf-spray', 'x', `203.0.113.${i}`);
        codes.push(response.status === 429 ? (await response.json()).error.code : response.status);
    }
    expect(codes.at(-1)).toBe('RATE_LIMITED');
});

test('a successful sign-in clears the account counter', async () => {
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 4; i += 1) await attempt('qa-bf-victim-2', 'wrong');
    verifyPassword.mockResolvedValue(true);
    expect((await attempt('qa-bf-victim-2', 'right')).status).toBe(200);
    verifyPassword.mockResolvedValue(false);
    expect((await attempt('qa-bf-victim-2', 'wrong')).status).toBe(401); // counter restarted at 1
});
