/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { user: { findUnique: jest.fn() } },
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(() => Promise.resolve(1)),
    isUserActive: jest.fn((status) => status === 'active'),
    listUserRoleCodes: jest.fn(() => Promise.resolve(['LEARNER'])),
    mapRoleCodesToSessionRole: jest.fn(() => 'learner'),
}));

jest.mock('@/lib/server/session-revocation', () => ({ isSessionRevoked: jest.fn(async () => false) }));

import prisma from '@/lib/prisma';
import { isSessionRevoked } from '@/lib/server/session-revocation';
import { createSessionToken, verifySessionToken } from './session';
import { getRequestSession } from './server/auth';

const requestWithToken = (token) => ({ cookies: { get: jest.fn(() => ({ value: token })) } });

beforeEach(() => {
    jest.clearAllMocks();
    process.env.SESSION_SECRET = 'phase2-test-secret-that-is-long-enough';
    prisma.user.findUnique.mockResolvedValue({ id: 7, username: 'me', email: 'me@example.test', status: 'active', tokenVersion: 2 });
});

test('an old token is rejected after the user tokenVersion is bumped', async () => {
    const token = await createSessionToken({ uid: 7, tv: 1 });
    await expect(getRequestSession(requestWithToken(token))).resolves.toBeNull();
});

test('a token re-issued after a password change is accepted', async () => {
    const token = await createSessionToken({ uid: 7, tv: 2 });
    await expect(getRequestSession(requestWithToken(token))).resolves.toMatchObject({ uid: 7, role: 'learner' });
});

test('a legacy token with no version counts as version zero', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 7, username: 'me', email: 'me@example.test', status: 'active', tokenVersion: 0 });
    const token = await createSessionToken({ uid: 7 });
    await expect(getRequestSession(requestWithToken(token))).resolves.toMatchObject({ uid: 7 });
});

test('session tokens preserve the current version for touch and authentication re-issuance', async () => {
    const token = await createSessionToken({ uid: 7, tv: 4 });
    const payload = await verifySessionToken(token);
    expect(payload.tv).toBe(4);
    const refreshed = await createSessionToken({ uid: 7, tv: Number(payload.tv) });
    await expect(verifySessionToken(refreshed)).resolves.toMatchObject({ uid: 7, tv: 4 });
});

// P7-BUG-001 / review M2: logout revokes the sign-in's sid; renewals keep it.
test('a logged-out sign-in (revoked sid) is refused even with the same cookie', async () => {
    const token = await createSessionToken({ uid: 7, tv: 2 });
    isSessionRevoked.mockResolvedValueOnce(true);
    await expect(getRequestSession(requestWithToken(token))).resolves.toBeNull();
    const payload = await verifySessionToken(token);
    expect(isSessionRevoked).toHaveBeenCalledWith(payload.sid);
});

test('every new user token names its sign-in; a renewal keeps sid and sign-in time', async () => {
    const first = await verifySessionToken(await createSessionToken({ uid: 7, tv: 2 }));
    expect(first.sid).toMatch(/^[0-9a-f]{32}$/);
    expect(first.at).toBe(first.iat);
    const other = await verifySessionToken(await createSessionToken({ uid: 7, tv: 2 }));
    expect(other.sid).not.toBe(first.sid);
    const renewed = await verifySessionToken(await createSessionToken({ uid: 7, tv: 2, sid: first.sid, at: first.at }, { issuedAt: first.iat + 60 }));
    expect(renewed).toMatchObject({ sid: first.sid, at: first.at });
    // Non-user tokens (OAuth state, QR) get no session claims.
    const state = await verifySessionToken(await createSessionToken({ kind: 'oauth' }));
    expect(state.sid).toBeUndefined();
});

test('the absolute lifetime caps exp and cannot be extended by renewals', async () => {
    const now = Math.floor(Date.now() / 1000);
    const { SESSION_ABSOLUTE_TIMEOUT_SECONDS, SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS } = jest.requireActual('./session');
    // Renewed 1 minute ago, signed in 13 h ago (cap 12 h): refused.
    const stale = await createSessionToken({ uid: 7, tv: 2, at: now - SESSION_ABSOLUTE_TIMEOUT_SECONDS - 3600 }, { issuedAt: now - 60, ttlSeconds: 3600, expiresAt: now + 3600 });
    await expect(verifySessionToken(stale)).resolves.toBeNull();
    // A renewal near the cap gets exp = at + cap, not iat + ttl.
    const at = now - SESSION_ABSOLUTE_TIMEOUT_SECONDS + 600;
    const capped = await verifySessionToken(await createSessionToken({ uid: 7, tv: 2, at }, { issuedAt: now, ttlSeconds: 12 * 3600 }));
    expect(capped.exp).toBe(at + SESSION_ABSOLUTE_TIMEOUT_SECONDS);
    // Remember-me has the longer cap.
    const remembered = await verifySessionToken(await createSessionToken({ uid: 7, tv: 2, rm: 1, at: now - SESSION_ABSOLUTE_TIMEOUT_SECONDS - 3600 }, { issuedAt: now, ttlSeconds: 3600 }));
    expect(remembered).not.toBeNull();
    expect(SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS).toBeGreaterThan(SESSION_ABSOLUTE_TIMEOUT_SECONDS);
});
