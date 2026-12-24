/** @jest-environment node */
// P7-BUG-001 / security review M2: logout ends the session on the server.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { $queryRaw: jest.fn(), $executeRaw: jest.fn(async () => 1), user: { update: jest.fn(async () => ({ id: 7 })) } },
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import { isSessionRevoked, revokeSessionPayload } from '@/lib/server/session-revocation';
import { GET, HEAD, POST } from './route';

const request = (token, headers = {}) => ({ cookies: { get: jest.fn(() => (token ? { value: token } : undefined)) }, headers: new Headers(headers), nextUrl: new URL('http://localhost/api/auth/logout'), url: 'http://localhost/api/auth/logout' });

beforeEach(() => {
    jest.clearAllMocks();
    process.env.SESSION_SECRET = 'phase7-logout-test-secret-long-enough';
});

test('logout revokes this sign-in (its sid) and audits without the sid', async () => {
    const token = await createSessionToken({ uid: 7, tv: 0 });
    const { sid } = await verifySessionToken(token);
    const response = await POST(request(token));
    expect(response.status).toBe(200);
    const insert = prisma.$executeRaw.mock.calls.find(([sql]) => sql.join('?').includes('INSERT IGNORE INTO revoked_sessions'));
    expect(insert.slice(1, 3)).toEqual([sid, 7]);
    expect(prisma.user.update).not.toHaveBeenCalled(); // other devices stay signed in
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'LOGOUT', entity: 'SESSION', details: { scope: 'session' } }));
    expect(JSON.stringify(writeAdminAudit.mock.calls)).not.toContain(sid);
    expect(response.headers.get('set-cookie')).toMatch(/lms_session=;/);
});

test('a token minted before sids existed is ended by bumping tokenVersion', async () => {
    const { revokeSessionPayload: revoke } = jest.requireActual('@/lib/server/session-revocation');
    await expect(revoke({ uid: 7, iat: 1, exp: 2 })).resolves.toEqual({ scope: 'all' });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7 }, data: { tokenVersion: { increment: 1 } } }));
});

test('no or a forged cookie: nothing is revoked, cookies are still cleared via POST', async () => {
    for (const token of [null, 'forged.token']) {
        const response = await POST(request(token));
        expect(response.status).toBe(200);
        expect(response.headers.get('set-cookie')).toMatch(/lms_session=;/);
    }
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
});

test('a database failure answers a coded 503 and still clears the browser cookies', async () => {
    prisma.$executeRaw.mockRejectedValueOnce(new Error('db down'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const response = await POST(request(await createSessionToken({ uid: 7 })));
    spy.mockRestore();
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('LOGOUT_FAILED');
    expect(response.headers.get('set-cookie')).toMatch(/lms_session=;/);
});

test('isSessionRevoked looks up only well-formed sids', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ hit: 1 }]);
    await expect(isSessionRevoked('a'.repeat(32))).resolves.toBe(true);
    await expect(isSessionRevoked("x' OR 1=1 --")).resolves.toBe(false);
    await expect(isSessionRevoked(undefined)).resolves.toBe(false);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    await expect(revokeSessionPayload({ uid: 0 })).resolves.toEqual({ scope: 'none' });
});

test.each(['GET', 'HEAD'])('%s is a coded 405 and never reads, revokes or clears the session', async (method) => {
    const handler = method === 'GET' ? GET : HEAD;
    expect(typeof handler).toBe('function');
    const req = request(await createSessionToken({ uid: 7, tv: 0 }));
    const response = await handler(req);
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    expect((await response.json()).error.code).toBe('METHOD_NOT_ALLOWED');
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(req.cookies.get).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test.each([
    { origin: 'https://example.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    { origin: 'null' },
])('cross-origin POST %j cannot revoke or clear cookies', async (headers) => {
    const req = request(await createSessionToken({ uid: 7, tv: 0 }), headers);
    const response = await POST(req);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('CROSS_SITE_REQUEST');
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(req.cookies.get).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('same-origin browser POST still revokes the session and clears cookies', async () => {
    const response = await POST(request(await createSessionToken({ uid: 7, tv: 0 }), {
        origin: 'http://localhost',
        'sec-fetch-site': 'same-origin',
    }));
    expect(response.status).toBe(200);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toMatch(/lms_session=;/);
});

test('production logout expires and marks all cookie scopes in separate headers', async () => {
    jest.replaceProperty(process, 'env', {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_PUBLIC_APP_URL: 'https://learn.example.test',
    });
    try {
        const response = await POST(request(null, { host: 'learn.example.test' }));
        expect(response.status).toBe(200);
        const headers = response.headers.getSetCookie();
        const expectedDomains = [null, 'learn.example.test', '.learn.example.test', 'example.test', '.example.test'];
        for (const [nameValue, maxAge] of [['lms_session=', 0], ['lms_logged_out=1', 600]]) {
            const cookies = headers.filter((header) => header.startsWith(nameValue + ';'));
            expect(cookies.map((header) => /; Domain=([^;]+)/.exec(header)?.[1] ?? null)).toEqual(expectedDomains);
            for (const cookie of cookies) {
                for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=lax', 'Max-Age=' + maxAge]) {
                    expect(cookie.toLowerCase()).toContain(attribute.toLowerCase());
                }
                if (maxAge === 0) expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
            }
        }
        expect(headers).toHaveLength(10);
    } finally {
        jest.restoreAllMocks();
    }
});
