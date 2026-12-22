/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { cohorts: { findFirst: jest.fn(), findMany: jest.fn() }, enrollment: { findUnique: jest.fn(), upsert: jest.fn(), count: jest.fn() }, course: { findFirst: jest.fn() }, $queryRaw: jest.fn(async () => [{ version: 0 }]) },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(), getRequestSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1), listUserRoleCodes: jest.fn(async () => ['LEARNER']) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/course-authoring/service', () => ({ enrollInAuthoringRound: jest.fn(), listAuthoringRoundChoices: jest.fn() }));
jest.mock('@/lib/session', () => ({ verifySessionToken: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/qr', () => ({ verifyRoundQrToken: jest.fn() }));
jest.mock('@/lib/server/notifications', () => ({ createAdminNotification: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { enrollInAuthoringRound, listAuthoringRoundChoices } from '@/lib/course-authoring/service';
import { verifyRoundQrToken } from '@/lib/course-authoring/qr';
import { POST } from './route';
import { GET as legacyGet } from '@/app/enroll/qr/route';

const TOKEN = 'eyJraW5kIjoicm91bmQifQ.c2lnbmF0dXJl';
const ROUND_PAYLOAD = { kind: 'round-qr-enroll', courseId: 46, cohortId: 46 };
const post = (body, headers = { origin: 'http://localhost' }) => POST(new Request('http://localhost/api/enroll/qr', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
}));

beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    verifyRoundQrToken.mockResolvedValue(ROUND_PAYLOAD);
    prisma.cohorts.findFirst.mockResolvedValue({ id: 46n });
    listAuthoringRoundChoices.mockResolvedValue([]);
    prisma.enrollment.findUnique.mockResolvedValue(null);
    enrollInAuthoringRound.mockResolvedValue({ enrollment: { id: 90n }, pending: false });
});

describe('GET /enroll/qr (old links)', () => {
    test('never enrols: it only redirects to the confirm page with the same token', async () => {
        const response = await legacyGet(new Request(`http://localhost/enroll/qr?t=${TOKEN}`, { headers: { cookie: 'lms_session=x' } }));
        expect(response.status).toBe(307);
        expect(response.headers.get('location')).toBe(`http://localhost/enroll/qr/confirm?t=${TOKEN}`);
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
        expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
        expect(prisma.enrollment.findUnique).not.toHaveBeenCalled();
    });

    test('uses APP_URL for the confirm link when configured', async () => {
        process.env.APP_URL = 'https://lms.example.test';
        const response = await legacyGet(new Request(`http://internal:3000/enroll/qr?t=${TOKEN}`));
        expect(response.headers.get('location')).toBe(`https://lms.example.test/enroll/qr/confirm?t=${TOKEN}`);
    });
});

describe('POST /api/enroll/qr', () => {
    test('enrols the caller once with the round from the token', async () => {
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, alreadyEnrolled: false, status: 'enrolled', courseId: 46, enrollmentId: 90, redirectTo: '/courses/46/learn?launch=1&fromQr=1' });
        expect(enrollInAuthoringRound).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, courseId: 46, cohortId: 46, organizationId: 1 }));
    });

    test('is idempotent: a repeat confirm reports the existing enrolment and writes nothing', async () => {
        prisma.enrollment.findUnique.mockResolvedValue({ id: 90n, status: 'enrolled' });
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(expect.objectContaining({ ok: true, alreadyEnrolled: true, enrollmentId: 90 }));
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
    });

    test('a parallel confirm that loses the race still answers success', async () => {
        prisma.enrollment.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 90n, status: 'pending' });
        enrollInAuthoringRound.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ALREADY_ENROLLED' }));
        const body = await (await post({ token: TOKEN })).json();
        expect(body).toEqual(expect.objectContaining({ ok: true, alreadyEnrolled: true, status: 'pending', redirectTo: '/courses/46?pendingApproval=1&fromQr=1' }));
    });

    test.each([
        ['expired or forged', null],
        ['wrong kind', { kind: 'session', courseId: 46, cohortId: 46 }],
        ['round token without a round', { kind: 'round-qr-enroll', courseId: 46 }],
    ])('a %s token is 400 INVALID_QR_TOKEN', async (_label, payload) => {
        verifyRoundQrToken.mockResolvedValue(payload);
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_QR_TOKEN');
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
    });

    test.each(['not-a-token', 'a.b.c', `${'a'.repeat(2050)}.b`, ''])('a malformed token %p is rejected before verification', async (token) => {
        const response = await post({ token });
        expect(response.status).toBe(400);
        expect(verifyRoundQrToken).not.toHaveBeenCalled();
    });

    test('the round in the token must belong to the course in the token', async () => {
        prisma.cohorts.findFirst.mockResolvedValue(null);
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_QR_TOKEN');
        expect(prisma.cohorts.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 46, course_id: 46, organization_id: 1 } }));
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
    });

    test.each([
        [{ origin: 'https://evil.example' }],
        [{ 'sec-fetch-site': 'cross-site' }],
        [{}],
    ])('a cross-site or origin-less request %p is 403 before any work', async (headers) => {
        const response = await post({ token: TOKEN }, headers);
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe('CROSS_SITE_REQUEST');
        expect(requireSession).not.toHaveBeenCalled();
    });

    test('same-origin fetch without an Origin header is accepted via Sec-Fetch-Site', async () => {
        expect((await post({ token: TOKEN }, { 'sec-fetch-site': 'same-origin' })).status).toBe(200);
    });

    test('a suspended learner cannot re-enrol through a QR', async () => {
        prisma.enrollment.findUnique.mockResolvedValue({ id: 90n, status: 'suspended' });
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe('ENROLLMENT_SUSPENDED');
    });

    test('round rule refusals are coded with Thai messages', async () => {
        enrollInAuthoringRound.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ROUND_FULL' }));
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(409);
        const body = await response.json();
        expect(body.error.code).toBe('ROUND_FULL');
        expect(body.error.message).toMatch(/[฀-๿]/);
    });

    test('non-JSON bodies are refused', async () => {
        const response = await POST(new Request('http://localhost/api/enroll/qr', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${TOKEN}` }));
        expect(response.status).toBe(415);
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
    });
});

describe('4c item 7: QR revocation by round version', () => {
    test('a token minted before "สร้างใหม่" (older qv) is refused like a forged one', async () => {
        prisma.$queryRaw.mockResolvedValueOnce([{ version: 2 }]);
        verifyRoundQrToken.mockResolvedValueOnce({ ...ROUND_PAYLOAD, qv: 1 });
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_QR_TOKEN');
    });

    test('a section-less course QR with rounds asks the learner to choose an available round', async () => {
        verifyRoundQrToken.mockResolvedValue({ kind: 'qr-enroll', courseId: 46 });
        listAuthoringRoundChoices.mockResolvedValue([{ id: 61, name: 'รอบพฤศจิกายน', startAt: new Date('2026-11-20T00:00:00Z'), endAt: null, available: true }]);
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(expect.objectContaining({ error: expect.objectContaining({ code: 'ROUND_REQUIRED' }), rounds: [expect.objectContaining({ id: 61, name: 'รอบพฤศจิกายน', available: true })] }));
        expect(listAuthoringRoundChoices).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, courseId: 46, organizationId: 1 }));
        expect(enrollInAuthoringRound).not.toHaveBeenCalled();
    });

    test('a selected course-QR round is course/org-scoped and enrols through the authoring round service', async () => {
        verifyRoundQrToken.mockResolvedValue({ kind: 'qr-enroll', courseId: 46 });
        listAuthoringRoundChoices.mockResolvedValue([{ id: 61, name: 'รอบพฤศจิกายน', startAt: null, endAt: null, available: true }]);
        const response = await post({ token: TOKEN, cohortId: 61 });
        expect(response.status).toBe(200);
        expect(enrollInAuthoringRound).toHaveBeenCalledWith(expect.objectContaining({ courseId: 46, cohortId: 61, userId: 7 }));
    });

    test.each([0, '61', 99])('a course-QR round outside the selected course/org is 400 INVALID_ROUND (%p)', async (cohortId) => {
        verifyRoundQrToken.mockResolvedValue({ kind: 'qr-enroll', courseId: 46 });
        listAuthoringRoundChoices.mockResolvedValue([{ id: 61, name: 'รอบพฤศจิกายน', startAt: null, endAt: null, available: true }]);
        const response = await post({ token: TOKEN, cohortId });
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_ROUND');
    });

    test('a token of the current version still works (legacy tokens without qv = version 0)', async () => {
        prisma.$queryRaw.mockResolvedValueOnce([{ version: 0 }]);
        const response = await post({ token: TOKEN });
        expect(response.status).toBe(200);
    });
});
