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
import { FREE_FAILURES, resetLoginBackoff } from '@/lib/server/login-backoff';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { POST as login } from './route';

const USER = { id: 7, username: 'qa-bf-victim', email: 'qa-bf-victim@example.test', passwordHash: 'hash', tokenVersion: 0, status: 'active', emailVerified: true, profile: null };
let ip = 0;
const attempt = (username, password, xff = `198.51.100.${(ip += 1) % 250}`) => login(new Request('http://localhost/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff }, body: JSON.stringify({ username, password }),
}));

beforeEach(() => {
    jest.clearAllMocks();
    resetLoginBackoff();
    jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    delete process.env.TRUSTED_PROXY_HOPS;
    process.env.SESSION_SECRET = 'phase7-login-backoff-secret-long-enough';
    prisma.user.findFirst.mockImplementation(async ({ where }) => {
        if (where.OR[0].username === 'qa-bf-victim') return USER;
        if (where.OR[0].username === 'qa-bf-victim-2') return { ...USER, id: 8 };
        return null;
    });
});

afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.TRUSTED_PROXY_HOPS;
});

test('a backed-off attempt from a fresh IP compares once against the dummy and returns the generic 401', async () => {
    verifyPassword.mockResolvedValue(false);
    const baseline = await outcome(await attempt('qa-bf-victim', 'wrong'));
    for (let i = 1; i < FREE_FAILURES; i += 1) await attempt('qa-bf-victim', 'wrong');
    verifyPassword.mockResolvedValue(true);
    verifyPassword.mockClear();
    expect(await outcome(await attempt('qa-bf-victim', 'right'))).toEqual(baseline);
    expect(verifyPassword.mock.calls).toEqual([['right', null]]);
});

test('the account-and-IP limit also verifies against the dummy exactly once', async () => {
    const user = { ...USER, id: 501 };
    prisma.user.findFirst.mockResolvedValueOnce(user);
    for (let i = 0; i < 10; i += 1) {
        takeRateLimitToken({ key: 'login:direct:user:501' });
    }
    verifyPassword.mockResolvedValue(true);
    const response = await outcome(await attempt(user.username, 'right'));
    expect(response).toMatchObject({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS' } }, retryAfter: null });
    expect(verifyPassword.mock.calls).toEqual([['right', null]]);
});

test('20 parallel guesses from separate trusted IPs perform five real comparisons and one total comparison per request', async () => {
    process.env.TRUSTED_PROXY_HOPS = '1';
    verifyPassword.mockImplementation(async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return false;
    });
    const responses = await Promise.all(Array.from({ length: 20 }, (_, i) =>
        attempt('qa-bf-victim', 'wrong', `198.51.100.${i + 100}`)
    ));
    for (const response of responses) {
        expect(await outcome(response)).toEqual({
            status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: expect.any(String) } }, retryAfter: null,
        });
    }
    expect(verifyPassword).toHaveBeenCalledTimes(20);
    expect(verifyPassword.mock.calls.filter(([, hash]) => hash === USER.passwordHash)).toHaveLength(FREE_FAILURES);

    Date.now.mockReturnValue(Date.now() + 1000);
    verifyPassword.mockResolvedValue(true);
    expect((await attempt('qa-bf-victim', 'right')).status).toBe(200);
});

test('an unknown user performs a dummy verification even if the comparison matches', async () => {
    verifyPassword.mockResolvedValue(true);
    const response = await attempt('qa-cxu-missing', 'wrong');
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe('INVALID_CREDENTIALS');
    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(verifyPassword).toHaveBeenCalledWith('wrong', null);
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
});

test.each([
    { purgedAt: new Date(), passwordHash: 'hash' },
    { purgedAt: null, passwordHash: null },
])('a closed account without usable credentials performs a dummy verification (%o)', async (closed) => {
    prisma.user.findFirst.mockResolvedValueOnce({ id: 85, status: 'closed', ...closed });
    verifyPassword.mockResolvedValue(true);
    const response = await attempt('qa-cxu-closed', 'wrong');
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe('INVALID_CREDENTIALS');
    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(verifyPassword).toHaveBeenCalledWith('wrong', null);
});

test.each(['closed', 'suspended', 'inactive'])('a correct password for a %s account retains the coded closed response', async (status) => {
    prisma.user.findFirst.mockResolvedValueOnce({ id: 86, status, passwordHash: 'hash', purgedAt: null });
    verifyPassword.mockResolvedValue(true);
    const response = await attempt('qa-cxu2-closed', 'right');
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('ACCOUNT_CLOSED');
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: {
            OR: [{ username: 'qa-cxu2-closed' }, { email: 'qa-cxu2-closed' }],
            AND: [{ OR: [
                { status: 'active' },
                { status: { in: ['closed', 'suspended', 'inactive'] }, deletedAt: null },
            ] }],
        },
        orderBy: { status: 'asc' },
    }));
});

test('an active unverified account still returns EMAIL_NOT_VERIFIED for a correct password', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({ ...USER, id: 87, emailVerified: false });
    verifyPassword.mockResolvedValue(true);
    const response = await attempt('qa-cxu2-unverified', 'right');
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('EMAIL_NOT_VERIFIED');
});

test('rotating untrusted addresses cannot bypass the account-and-IP budget', async () => {
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 10; i += 1) {
        expect((await attempt('qa-bf-spray', 'wrong', `203.0.113.${i}`)).status).toBe(401);
        Date.now.mockReturnValue(Date.now() + 1000);
    }
    verifyPassword.mockClear();
    expect((await attempt('qa-bf-spray', 'wrong', '203.0.113.10')).status).toBe(401);
    expect(verifyPassword.mock.calls).toEqual([['wrong', null]]);
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(11);
});

test('a successful sign-in clears the account counter', async () => {
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 4; i += 1) await attempt('qa-bf-victim-2', 'wrong');
    verifyPassword.mockResolvedValue(true);
    expect((await attempt('qa-bf-victim-2', 'right')).status).toBe(200);
    verifyPassword.mockResolvedValue(false);
    expect((await attempt('qa-bf-victim-2', 'wrong')).status).toBe(401); // counter restarted at 1
});

// Simulate MySQL's accent- and case-insensitive identifier lookup at the route seam.
function collationUser(id, username, status = 'active') {
    const user = { ...USER, id, username, email: `${username}@example.test`, status, purgedAt: null };
    const collation = new Intl.Collator('en', { sensitivity: 'base' });
    prisma.user.findFirst.mockImplementation(async ({ where }) => {
        const matchesStatus = where.AND[0].OR.some((condition) => condition.status === status || condition.status.in?.includes(status));
        const identifier = where.OR[0].username;
        return matchesStatus && [user.username, user.email].some((value) => collation.compare(identifier, value) === 0) ? user : null;
    });
    return user;
}

async function outcome(response) {
    return { status: response.status, body: await response.json(), retryAfter: response.headers.get('retry-after') };
}

test.each([
    ['zero-width space', (value) => value.slice(0, 5) + '\u200B' + value.slice(5)],
    ['sharp s', (value) => value.replace('ss', 'ß')],
    ['case', (value) => value.toUpperCase()],
    ['accent', (value) => value.replace('a', 'á')],
    ['email', (value) => value + '@example.test'],
])('account aliases (%s) share the comparison budget without exposing account existence', async (variant, alias) => {
    const suffix = variant.replaceAll(' ', '-');
    const user = collationUser(suffix, 'qa-cxf-klasse-' + suffix);
    const missing = 'qa-cxf-masse-' + suffix;
    verifyPassword.mockResolvedValue(false);
    const miss = await outcome(await attempt(missing, 'wrong'));
    for (let i = 1; i < FREE_FAILURES; i += 1) await attempt(missing, 'wrong');
    for (let i = 0; i < FREE_FAILURES; i += 1) await attempt(user.username, 'wrong');
    expect(await outcome(await attempt(alias(user.username), 'wrong'))).toEqual(miss);
    expect(verifyPassword.mock.calls.filter(([, hash]) => hash === USER.passwordHash)).toHaveLength(FREE_FAILURES);
    expect(verifyPassword).toHaveBeenLastCalledWith('wrong', null);
    expect(await outcome(await attempt(alias(missing), 'wrong'))).toEqual(miss);
});

test('closed accounts also share one back-off across username and email', async () => {
    const user = collationUser(83, 'qa-cxf-closed', 'closed');
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < FREE_FAILURES; i += 1) await attempt(user.username, 'wrong');
    verifyPassword.mockResolvedValue(true);
    const blocked = await outcome(await attempt(user.email, 'right'));
    expect(blocked).toMatchObject({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS' } }, retryAfter: null });
    expect(verifyPassword).toHaveBeenCalledTimes(FREE_FAILURES + 1);
    expect(verifyPassword).toHaveBeenLastCalledWith('right', null);
});

test('successful sign-in via an alias clears the shared failure and IP counters', async () => {
    const user = collationUser(84, 'qa-cxf-clear');
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 4; i += 1) await attempt(user.username, 'wrong');
    verifyPassword.mockResolvedValue(true);
    expect((await attempt(user.email, 'right')).status).toBe(200);
    verifyPassword.mockResolvedValue(false);
    verifyPassword.mockClear();
    for (let i = 0; i < FREE_FAILURES; i += 1) expect((await attempt('qá-cxf-clear', 'wrong')).status).toBe(401);
    expect((await attempt(user.username, 'wrong')).status).toBe(401);
    expect(verifyPassword.mock.calls.filter(([, hash]) => hash === USER.passwordHash)).toHaveLength(FREE_FAILURES);
    expect(verifyPassword).toHaveBeenLastCalledWith('wrong', null);
});

test('the trusted client address allows thirty failures per minute across distinct identifiers', async () => {
    process.env.TRUSTED_PROXY_HOPS = '1';
    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 30; i += 1) {
        const response = await attempt('missing-' + i, 'wrong', '203.0.113.' + i + ', 198.51.100.180');
        expect(response.status).toBe(401);
    }
    for (const response of await Promise.all(Array.from({ length: 30 }, (_, i) =>
        attempt('fresh-' + i, 'wrong', '198.51.100.180')
    ))) {
        expect(await outcome(response)).toEqual({
            status: 429, body: { error: { code: 'RATE_LIMITED', message: expect.stringMatching(/[\u0E00-\u0E7F]/) } }, retryAfter: '60',
        });
    }
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(30);
    expect(verifyPassword).toHaveBeenCalledTimes(30);
    expect((await attempt('fresh', 'wrong', '198.51.100.181')).status).toBe(401);
    Date.now.mockReturnValue(Date.now() + 60_000);
    expect((await attempt('fresh', 'wrong', '198.51.100.180')).status).toBe(401);
});

test('30 simultaneous valid sign-ins on one IPv6 network wait for slots and refund their IP tokens', async () => {
    process.env.TRUSTED_PROXY_HOPS = '1';
    let active = 0;
    let peak = 0;
    prisma.user.findFirst.mockImplementation(async ({ where }) => ({
        ...USER, id: Number(where.OR[0].username), status: 'active', emailVerified: true,
    }));
    verifyPassword.mockImplementation(async () => {
        active += 1;
        peak = Math.max(active, peak);
        await new Promise((resolve) => setImmediate(resolve));
        active -= 1;
        return true;
    });
    const burst = await Promise.all(Array.from({ length: 30 }, (_, i) =>
        attempt(String(i + 100), 'right', '2001:db8:1234:5678::1')
    ));
    expect(burst.map(({ status }) => status)).toEqual(Array(30).fill(200));
    expect(peak).toBe(8);

    verifyPassword.mockResolvedValue(false);
    for (let i = 0; i < 30; i += 1) {
        const ip = `2001:db8:1234:5678::${(i + 1).toString(16)}`;
        expect((await attempt(String(i + 200), 'wrong', ip)).status).toBe(401);
    }
    expect((await attempt('300', 'wrong', '2001:db8:1234:5678:abcd::1')).status).toBe(429);
    expect((await attempt('300', 'wrong', '2001:db8:1234:5679::1')).status).toBe(401);
});

test.each([
    ['closed', true, 'ACCOUNT_CLOSED'],
    ['active', false, 'EMAIL_NOT_VERIFIED'],
])('correct credentials yielding %s/%s refund IP tokens', async (status, emailVerified, code) => {
    verifyPassword.mockResolvedValue(true);
    for (let i = 0; i < 31; i += 1) {
        prisma.user.findFirst.mockResolvedValueOnce({ ...USER, id: 600 + i, status, emailVerified });
        const response = await attempt('refund', 'right', `192.0.2.${status === 'closed' ? 230 : 231}`);
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe(code);
    }
});

test('the comparison queue times out after 1.5 seconds and releases slots on error', async () => {
    process.env.TRUSTED_PROXY_HOPS = '1';
    let enter;
    const filled = new Promise((resolve) => { enter = resolve; });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    verifyPassword.mockImplementation(() => {
        if (verifyPassword.mock.calls.length === 8) enter();
        return held;
    });
    const inFlight = Promise.all(Array.from({ length: 8 }, (_, i) =>
        attempt('shared-cap-' + i, 'wrong', '192.0.2.' + i)
    ));
    try {
        await filled;
        const response = await attempt('waiting', 'wrong', '192.0.2.215');
        expect(response.status).toBe(429);
        expect(response.headers.get('Retry-After')).toBe('1');
        expect((await response.json()).error.code).toBe('RATE_LIMITED');
        expect(verifyPassword).toHaveBeenCalledTimes(8);
    } finally {
        release(false);
        await inFlight;
    }

    verifyPassword.mockRejectedValueOnce(new Error('comparison failed'));
    const logger = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await attempt('comparison-failure', 'wrong', '192.0.2.201')).status).toBe(500);
    logger.mockRestore();
    verifyPassword.mockClear();
    const retry = await Promise.all(Array.from({ length: 8 }, (_, i) =>
        attempt('available-' + i, 'wrong', '192.0.2.' + i)
    ));
    expect(retry.every(({ status }) => status === 401)).toBe(true);
    expect(verifyPassword).toHaveBeenCalledTimes(8);
});

test.each([false, true])('login writes one session cookie and clears every logout-marker scope (rememberMe=%s)', async (rememberMe) => {
    jest.replaceProperty(process, 'env', {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_PUBLIC_APP_URL: 'https://learn.example.test',
    });
    verifyPassword.mockResolvedValue(true);
    prisma.user.findFirst.mockResolvedValueOnce({ ...USER, id: 500 });
    const response = await login(new Request('https://learn.example.test/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', host: 'learn.example.test' },
        body: JSON.stringify({ username: 'qa-bf-victim', password: 'fixture', rememberMe }),
    }));
    expect(response.status).toBe(200);
    const headers = response.headers.getSetCookie().map((header) => header.replace(/^lms_session=[^;]+/, 'lms_session=<redacted>'));
    const session = headers.filter((header) => header.startsWith('lms_session='));
    expect(session).toHaveLength(1);
    expect(session[0]).toMatch(/^lms_session=<redacted>;/);
    for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=lax']) {
        expect(session[0]).toContain(attribute);
    }
    expect(/Max-Age=604800/i.test(session[0])).toBe(rememberMe);
    const markers = headers.filter((header) => header.startsWith('lms_logged_out='));
    expect(markers).toHaveLength(5);
    expect(markers.map((header) => /; Domain=([^;]+)/.exec(header)?.[1] ?? null))
        .toEqual([null, 'learn.example.test', '.learn.example.test', 'example.test', '.example.test']);
    for (const marker of markers) {
        expect(marker).toMatch(/^lms_logged_out=;/);
        expect(marker).toMatch(/Max-Age=0/);
        expect(marker).toMatch(/Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
        for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=lax']) {
            expect(marker.toLowerCase()).toContain(attribute.toLowerCase());
        }
    }
});
