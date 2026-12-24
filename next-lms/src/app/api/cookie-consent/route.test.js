/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $executeRaw: jest.fn() } }));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: {} }));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(), getRequestSession: jest.fn() }));

import prisma from '@/lib/prisma';
import { COOKIE_CONSENT_SOURCES, resolveCookiePolicyVersion } from '@/lib/cookie-consent';
import { getRequestIp, getRequestSession } from '@/lib/server/auth';
import { GET, POST } from './route';

const url = 'http://localhost/api/cookie-consent';
const policyVersion = resolveCookiePolicyVersion();
const validConsent = { consentId: 'qa-cxb-by-unit-test', source: 'banner_reject', policyVersion, choice: 'essential', version: 1 };
const request = (data) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

let testNo = 0;
beforeEach(() => {
    jest.clearAllMocks();
    getRequestIp.mockReturnValue(`test-cookie-consent-${++testNo}`);
    getRequestSession.mockResolvedValue(null);
    prisma.$executeRaw.mockResolvedValue(1);
});

test('returns the server policy version publicly and accepts each current source anonymously', async () => {
    expect(await (await GET()).json()).toEqual({ success: true, policyVersion });
    for (const source of COOKIE_CONSENT_SOURCES) {
        const result = await POST(request({ consent: { ...validConsent, source } }));
        expect(result.status).toBe(200);
        expect(await result.json()).toMatchObject({ success: true, policyVersion });
        expect(prisma.$executeRaw).toHaveBeenLastCalledWith(expect.any(Array), validConsent.consentId, null, 'essential', expect.any(String), 1, policyVersion, source, expect.any(String), null);
    }
});

test.each([
    { source: '=1+1' }, { source: ['banner_reject'] }, { source: '' },
    { policyVersion: '@SUM(1+1)' }, { policyVersion: [policyVersion] }, { policyVersion: '' },
    { consentId: 'x'.repeat(65) }, { consentId: ['a'] }, { version: 2 ** 32 },
    { choice: {} }, { categories: { analytics: 'false' } }, { categories: [] }, { timestamp: {} },
])('rejects invalid supplied values: %j', async (override) => {
    const result = await POST(request({ ...validConsent, ...override }));
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ error: { code: 'CONSENT_PAYLOAD_INVALID', message: expect.any(String) } });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('rejects a malformed wrapper and an oversized body before writing', async () => {
    expect((await POST(request({ consent: [] }))).status).toBe(400);
    expect((await POST(request({ consentId: 'x'.repeat(4096) }))).status).toBe(413);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('rate limits even invalid requests and returns a Retry-After header', async () => {
    for (let i = 0; i < 30; i++) expect((await POST(request({ source: '=1+1' }))).status).toBe(400);
    const limited = await POST(request(validConsent));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});
