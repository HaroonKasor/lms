/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    },
}));
jest.mock('@/lib/password', () => ({ verifyPassword: jest.fn(), hashPassword: jest.fn() }));
jest.mock('@/lib/server/password-reset', () => ({
    consumePasswordResetToken: jest.fn(),
    cleanupPasswordResetTokens: jest.fn(),
}));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/session', () => ({
    SESSION_COOKIE_NAME: 'lms_session',
    createSessionToken: jest.fn(() => Promise.resolve('signed-token')),
    verifySessionToken: jest.fn(),
    getSessionCookieOptions: jest.fn(() => ({ path: '/' })),
    getLogoutMarkerCookieOptions: jest.fn(() => ({ path: '/' })),
    getCandidateCookieDomains: jest.fn(() => []),
    LOGOUT_MARKER_COOKIE_NAME: 'lms_logged_out',
    SESSION_NON_REMEMBER_TTL_SECONDS: 100,
    SESSION_TTL_SECONDS: 200,
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '127.0.0.1') }));
jest.mock('@/lib/server/rate-limit', () => ({
    takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
    clearRateLimitKey: jest.fn(),
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)),
    getUserDisplayName: jest.fn((user) => user.username),
    listUserRoleCodes: jest.fn(() => Promise.resolve(['LEARNER'])),
    mapRoleCodesToSessionRole: jest.fn(() => 'learner'),
}));
jest.mock('@/lib/server/session-revocation', () => ({ isSessionRevoked: jest.fn(async () => false) }));
jest.mock('@/lib/server/enrollment-email-reminders', () => ({ triggerEnrollmentExpiryReminderSweep: jest.fn(() => Promise.resolve()) }));

import prisma from '@/lib/prisma';
import { hashPassword, verifyPassword } from '@/lib/password';
import { consumePasswordResetToken, cleanupPasswordResetTokens } from '@/lib/server/password-reset';
import { readJsonBody } from '@/lib/server/request-validation';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import { POST as resetPassword } from './reset-password/route';
import { POST as login } from './login/route';
import { POST as touch } from './touch/route';

beforeEach(() => {
    jest.clearAllMocks();
    readJsonBody.mockResolvedValue({ data: { token: 'reset-token', password: 'Valid1234', confirmPassword: 'Valid1234' } });
    consumePasswordResetToken.mockResolvedValue({ userId: 7 });
    prisma.user.findUnique.mockResolvedValue({ id: 7, status: 'active', tokenVersion: 6 });
    hashPassword.mockResolvedValue('hash');
    prisma.user.update.mockResolvedValue({});
    verifySessionToken.mockResolvedValue({ uid: 7, role: 'learner', tv: 6, rm: 1 });
    prisma.user.findFirst.mockResolvedValue({
        id: 7, username: 'me', email: 'me@example.test', passwordHash: 'hash', tokenVersion: 6,
        status: 'active', emailVerified: true, profile: null,
    });
});

test('password reset increments tokenVersion and removes reset tokens', async () => {
    const response = await resetPassword(new Request('http://localhost', { method: 'POST' }));
    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { passwordHash: 'hash', passwordSetAt: expect.any(Date), tokenVersion: { increment: 1 } } });
    expect(cleanupPasswordResetTokens).toHaveBeenCalledWith(7);
});

test('login and auth/touch carry the current tokenVersion', async () => {
    readJsonBody.mockResolvedValue({ data: { username: 'me', password: 'Valid1234' } });
    verifyPassword.mockResolvedValue(true);
    const loginResponse = await login(new Request('http://localhost', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'me', password: 'Valid1234' }) }));
    expect(loginResponse.status).toBe(200);
    expect(createSessionToken).toHaveBeenCalledWith(expect.objectContaining({ uid: 7, tv: 6 }), expect.anything());
    const touchResponse = await touch({ cookies: { get: jest.fn(() => ({ value: 'old-token' })) }, headers: new Headers(), url: 'http://localhost' });
    expect(touchResponse.status).toBe(200);
    expect(createSessionToken).toHaveBeenCalledWith(expect.objectContaining({ uid: 7, tv: 6 }), expect.anything());
});

test('touch preserves mcp for a session that must change its password', async () => {
    verifySessionToken.mockResolvedValue({ uid: 7, role: 'learner', tv: 6, rm: 0, mcp: 1 });
    prisma.user.findUnique.mockResolvedValue({ id: 7, status: 'active', tokenVersion: 6, mustChangePassword: true });
    const response = await touch({ cookies: { get: jest.fn(() => ({ value: 'old-token' })) }, headers: new Headers(), url: 'http://localhost' });
    expect(response.status).toBe(200);
    expect(createSessionToken).toHaveBeenCalledWith(expect.objectContaining({ mcp: 1 }), expect.anything());
});
