/** @jest-environment node */
// Security review H3 (pre-account takeover through Google linking) and L9
// (PKCE S256, CSPRNG state, closed accounts refused before any write).
jest.mock('@/lib/prisma', () => {
    const db = {
        userAuthIdentity: { findUnique: jest.fn() },
        user: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        userProfile: { upsert: jest.fn() },
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/password', () => ({ hashPassword: jest.fn(async (value) => `hash:${value.length}`) }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    ensureUserRole: jest.fn(),
    getUserDisplayName: jest.fn((u) => u.username),
    listUserRoleCodes: jest.fn(async () => ['LEARNER']),
    mapRoleCodesToSessionRole: jest.fn(() => 'learner'),
}));
jest.mock('@/lib/server/user-auth-identities', () => ({ AUTH_PROVIDER_GOOGLE: 'google', upsertUserAuthIdentity: jest.fn(async () => null) }));
jest.mock('@/lib/server/login-events', () => ({ recordLoginEvent: jest.fn(async () => null) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

jest.mock('@/lib/server/session-revocation', () => ({ revokeSessionPayload: jest.fn(async () => ({ scope: 'sid' })) }));

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { proxy } from '@/proxy';
import { POST as logout } from '../logout/route';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import { GET as start } from './start/route';
import { GET as callback } from './callback/route';

const VERIFIER = 'v'.repeat(43);
const SQUATTED = { id: 40, username: 'victim', email: 'victim@example.test', status: 'active', deletedAt: null, purgedAt: null, emailVerified: false, tokenVersion: 3, mustChangePassword: false, passwordSetAt: new Date(), profile: { avatarUrl: 'x' } };

function cookieRequest(url, cookies = {}) {
    const request = new Request(url);
    request.nextUrl = new URL(url);
    request.cookies = { get: (name) => (cookies[name] ? { value: cookies[name] } : undefined) };
    return request;
}

// Google's token and userinfo answers come from the fetch mock in beforeEach.
async function callbackWith({ cv = VERIFIER } = {}) {
    const state = await createSessionToken({ typ: 'oauth-google', nonce: 'n-1', next: '', rm: 0, ...(cv === null ? {} : { cv }) }, { ttlSeconds: 600 });
    return callback(cookieRequest('http://localhost/api/auth/google/callback?code=c-1&state=n-1', { lms_oauth_google_state: state }));
}

beforeEach(() => {
    jest.clearAllMocks();
    process.env.SESSION_SECRET = 'phase7-google-test-secret-long-enough';
    process.env.GOOGLE_CLIENT_ID = 'client';
    process.env.GOOGLE_CLIENT_SECRET = 'secret';
    process.env.APP_URL = 'http://localhost';
    global.fetch = jest.fn(async (url) => ({
        ok: true,
        json: async () => (String(url).includes('/token') ? { access_token: 'at' } : { sub: 'g-sub-1', email: 'victim@example.test', email_verified: true, name: 'V' }),
    }));
    prisma.userAuthIdentity.findUnique.mockResolvedValue(null);
    prisma.user.update.mockImplementation(async ({ where, data }) => ({ ...SQUATTED, id: where.id, emailVerified: true, tokenVersion: data.tokenVersion ? SQUATTED.tokenVersion + 1 : SQUATTED.tokenVersion, passwordSetAt: data.passwordSetAt === null ? null : SQUATTED.passwordSetAt }));
});

test('start sends a PKCE S256 challenge for the verifier kept in the signed state cookie', async () => {
    const response = await start(cookieRequest('http://localhost/api/auth/google/start'));
    const location = new URL(response.headers.get('location'));
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const state = /lms_oauth_google_state=([^;]+)/.exec(response.headers.get('set-cookie'))[1];
    const payload = await verifySessionToken(state);
    expect(payload.cv).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(payload.nonce).toMatch(/^[0-9a-f-]{36}$/);
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload.cv))).toString('base64url');
    expect(location.searchParams.get('code_challenge')).toBe(digest);
});

test('the callback sends the code_verifier, and a state without one is refused', async () => {
    prisma.user.findFirst.mockResolvedValue({ ...SQUATTED, emailVerified: true });
    await callbackWith();
    const tokenBody = new URLSearchParams(global.fetch.mock.calls[0][1].body);
    expect(tokenBody.get('code_verifier')).toBe(VERIFIER);
    jest.clearAllMocks();
    const response = await callbackWith({ cv: null });
    expect(response.headers.get('location')).toContain('error=google_invalid_state');
    expect(global.fetch).not.toHaveBeenCalled();
});

test('H3: Google verifying an UNVERIFIED password account discards that password and its sessions', async () => {
    prisma.user.findFirst.mockResolvedValue(SQUATTED);
    const response = await callbackWith();
    expect(response.headers.get('location')).toContain('/auth/callback');
    const update = prisma.user.update.mock.calls[0][0];
    expect(update.data).toMatchObject({ emailVerified: true, passwordSetAt: null, tokenVersion: { increment: 1 } });
    expect(update.data.passwordHash).toMatch(/^hash:/);
    // The new session carries the bumped version (old sessions are dead).
    const session = /lms_session=([^;]+)/.exec(response.headers.get('set-cookie'))[1];
    expect((await verifySessionToken(session)).tv).toBe(4);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ entityId: 40, details: expect.objectContaining({ reason: 'PRE_ACCOUNT_TAKEOVER_GUARD' }) }));
});

test('a verified account keeps its password; nothing is selected beyond the sign-in allowlist', async () => {
    prisma.user.findFirst.mockResolvedValue({ ...SQUATTED, emailVerified: true });
    await callbackWith();
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ lastLoginAt: expect.any(Date) });
    expect(JSON.stringify(prisma.user.findFirst.mock.calls[0][0])).not.toMatch(/passwordHash|include/);
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('the linked Google sub wins over the e-mail', async () => {
    prisma.userAuthIdentity.findUnique.mockResolvedValue({ userId: 41 });
    prisma.user.findUnique.mockResolvedValue({ ...SQUATTED, id: 41, email: 'changed@example.test', emailVerified: true });
    await callbackWith();
    expect(prisma.userAuthIdentity.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { provider_providerUserId: { provider: 'google', providerUserId: 'g-sub-1' } } }));
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.update.mock.calls[0][0].where).toEqual({ id: 41 });
});

test.each([['suspended', { status: 'suspended' }], ['closed', { status: 'closed' }], ['trashed', { deletedAt: new Date() }], ['purged', { purgedAt: new Date() }]])('a %s account is refused before any write', async (_label, change) => {
    prisma.user.findFirst.mockResolvedValue({ ...SQUATTED, ...change });
    const response = await callbackWith();
    expect(response.headers.get('location')).toContain('error=google_account_closed');
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.userProfile.upsert).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie') || '').not.toMatch(/lms_session=[^;]/);
});

test('Google sign-in after logout clears the host-only marker and admits the fresh session through proxy', async () => {
    const host = 'learn.example.test';
    const origin = 'https://' + host;
    jest.replaceProperty(process, 'env', {
        ...process.env, NODE_ENV: 'production', APP_URL: origin, NEXT_PUBLIC_APP_URL: origin,
    });
    try {
        prisma.user.findFirst.mockResolvedValue({ ...SQUATTED, emailVerified: true });
        const oldSession = await createSessionToken({ uid: 40, role: 'learner' });
        // Track the host-only cookies from the route headers as a browser would.
        const jar = new Map([['lms_session', oldSession]]);
        const request = (path, method = 'GET') => new NextRequest(origin + path, {
            method, headers: { host, cookie: [...jar].map(([name, value]) => name + '=' + value).join('; ') },
        });
        const applyHostCookies = (headers) => {
            for (const header of headers) {
                if (/; Domain=/i.test(header)) continue;
                const [pair] = header.split(';');
                const index = pair.indexOf('=');
                const name = pair.slice(0, index);
                if (/; Max-Age=0/i.test(header)) jar.delete(name);
                else jar.set(name, pair.slice(index + 1));
            }
        };
        const logoutResponse = await logout(request('/api/auth/logout', 'POST'));
        expect(logoutResponse.status).toBe(200);
        applyHostCookies(logoutResponse.headers.getSetCookie());
        expect(jar.get('lms_logged_out')).toBe('1');
        expect((await proxy(request('/dashboard'))).status).toBe(307);

        const startResponse = await start(request('/api/auth/google/start'));
        applyHostCookies(startResponse.headers.getSetCookie());
        const nonce = new URL(startResponse.headers.get('location')).searchParams.get('state');
        const response = await callback(request('/api/auth/google/callback?code=fixture&state=' + nonce));
        expect(new URL(response.headers.get('location')).pathname).toBe('/auth/callback');
        const cookies = response.headers.getSetCookie();
        expect(cookies.filter((cookie) => /^lms_session=/.test(cookie)).length).toBe(1);
        for (const name of ['lms_logged_out', 'lms_oauth_google_state']) {
            const clears = cookies.filter((cookie) => cookie.startsWith(name + '=;'));
            expect(clears.map((cookie) => /; Domain=([^;]+)/.exec(cookie)?.[1] ?? null))
                .toEqual([null, host, '.' + host, 'example.test', '.example.test']);
            expect(clears.every((cookie) => /; Max-Age=0/.test(cookie) && /; Secure/.test(cookie))).toBe(true);
        }
        applyHostCookies(cookies);
        expect(jar.has('lms_logged_out')).toBe(false);
        expect(jar.has('lms_oauth_google_state')).toBe(false);
        expect((await proxy(request('/dashboard'))).status).toBe(200);
    } finally {
        jest.restoreAllMocks();
    }
});
