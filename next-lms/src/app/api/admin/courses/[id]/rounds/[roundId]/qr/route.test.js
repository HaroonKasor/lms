/** @jest-environment node */
// 4c item 7: round QR minting is audited; "สร้างใหม่" bumps the version.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { cohorts: { findFirst: jest.fn() }, $executeRaw: jest.fn(async () => 1), $queryRaw: jest.fn() },
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/qr', () => ({ createRoundQrToken: jest.fn(async () => 'tok'), roundQrTtlSeconds: jest.fn(() => 3600) }));
jest.mock('@/lib/server/qr-enroll', () => ({ configuredAppOrigin: jest.fn(() => 'http://app.test'), qrConfirmPath: jest.fn((token) => `/enroll/qr?t=${token}`) }));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    ...jest.requireActual('@/lib/course-authoring/route-utils'),
    authoringRequest: jest.fn(async () => ({ organizationId: 1, session: { uid: 9, isAdmin: true } })),
    managedCourse: jest.fn(async () => ({ id: 2 })),
}));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { createRoundQrToken } from '@/lib/course-authoring/qr';
import { POST } from './route';

const ctx = { params: Promise.resolve({ id: '2', roundId: '4' }) };
const post = (body) => POST(new Request('http://localhost/x', body === undefined
    ? { method: 'POST' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), ctx);

beforeEach(() => {
    jest.clearAllMocks();
    prisma.cohorts.findFirst.mockResolvedValue({ id: 4 });
    prisma.$queryRaw.mockResolvedValue([{ version: 3 }]);
});

test('a plain mint uses the current version, does not revoke, and is audited', async () => {
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expect.objectContaining({ token: 'tok', version: 3, url: 'http://app.test/enroll/qr?t=tok' }));
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(createRoundQrToken).toHaveBeenCalledWith(expect.objectContaining({ kind: 'round-qr-enroll', cohortId: 4, qv: 3 }));
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'QR_MINT', entity: 'ROUND', entityId: 4 }));
});

test('{ regenerate: true } bumps the round version first (older links revoked) and is audited as such', async () => {
    prisma.$queryRaw.mockResolvedValue([{ version: 4 }]);
    const response = await post({ regenerate: true });
    expect(response.status).toBe(200);
    expect(prisma.$executeRaw.mock.calls[0][0].join('?')).toContain('qr_token_version = qr_token_version + 1');
    expect(createRoundQrToken).toHaveBeenCalledWith(expect.objectContaining({ qv: 4 }));
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'QR_REGENERATE' }));
});

test.each([[{ regenerate: 'yes' }], [{ regenerate: true, extra: 1 }]])('%j → 400', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(createRoundQrToken).not.toHaveBeenCalled();
});

test.each([
    ['no body', { method: 'POST' }],
    ['an empty JSON body', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '' }],
    ['an empty object', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }],
])('QA round 3 N8: %s mints a link', async (_label, init) => {
    const response = await POST(new Request('http://localhost/x', init), ctx);
    expect(response.status).toBe(200);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('QA round 3 N8: invalid JSON is a coded 400', async () => {
    const response = await POST(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' }), ctx);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_JSON');
});
