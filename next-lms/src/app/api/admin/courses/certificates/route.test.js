/** @jest-environment node */
// 4c HIGH: the certificate approval queue returned whole user rows
// (passwordHash, email, tokenVersion …). Deep key scan of GET and PATCH.

jest.mock('@/lib/prisma', () => {
    const db = {
        certificateRequest: { count: jest.fn(), findMany: jest.fn(), update: jest.fn() },
        certificate: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
        $transaction: jest.fn(),
    };
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { GET, PATCH } from './route';

const SECRET = /password|hash|token|secret/i;
function keysDeep(value, out = []) {
    if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
    else if (value && typeof value === 'object' && !(value instanceof Date)) {
        for (const [key, child] of Object.entries(value)) { out.push(key); keysDeep(child, out); }
    }
    return out;
}
// What a raw include would carry; the select must never ask for any of it.
const FULL_USER = { id: 70, username: 'learner', email: 'l@example.test', passwordHash: '$argon2id$x', tokenVersion: 3, googleSub: 'g', profile: { firstName: 'ผู้', lastName: 'เรียน', phone: '0800000000' } };

beforeEach(() => {
    jest.clearAllMocks();
    prisma.certificateRequest.count.mockResolvedValue(1);
    // Echo only what the select asked for, like Prisma does.
    prisma.certificateRequest.findMany.mockImplementation(async ({ select }) => {
        const pick = (source, shape) => Object.fromEntries(Object.entries(shape).filter(([, on]) => on).map(([key, on]) => [key, on === true ? source[key] : pick(source[key] || {}, on.select)]));
        const row = { id: 5, status: 'pending', createdAt: new Date(), enrollment: { id: 21, userId: 70, completedAt: new Date(), courses: { id: 46, title: 'คอร์ส', courseCode: 'C1', description: 'x' }, organization_users: { users: FULL_USER } } };
        return select ? [pick(row, select)] : [row];
    });
});

test('GET selects display fields only: no password, hash, token, secret or email', async () => {
    const response = await GET(new Request('http://localhost/api/admin/courses/certificates'));
    expect(response.status).toBe(200);
    const body = await response.json();
    const keys = keysDeep(body);
    expect(keys.filter((key) => SECRET.test(key))).toEqual([]);
    expect(keys).not.toContain('email');
    const call = prisma.certificateRequest.findMany.mock.calls[0][0];
    expect(call.include).toBeUndefined();
    expect(keysDeep(call.select).filter((key) => SECRET.test(key) || key === 'email')).toEqual([]);
    // The fields the admin UI reads are still there.
    expect(body.requests[0].enrollment.organization_users.users).toEqual({ id: 70, username: 'learner', profile: { firstName: 'ผู้', lastName: 'เรียน' } });
    expect(body.requests[0].enrollment.courses.title).toBe('คอร์ส');
});

test('PATCH answers with the decision fields only, never a user row', async () => {
    prisma.certificateRequest.findMany.mockResolvedValue([{ id: 5, status: 'pending', enrollmentId: 21 }]);
    const tx = {
        certificateRequest: {
            updateMany: jest.fn(async () => ({ count: 1 })),
            findUniqueOrThrow: jest.fn(async () => ({ id: 5, enrollmentId: 21, status: 'rejected', decidedAt: new Date(), decidedById: 1, enrollment: { id: 21, organization_users: { users: FULL_USER } } })),
        },
        $executeRaw: jest.fn(async () => 1),
    };
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    const response = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestIds: [5], decision: 'rejected' }),
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(keysDeep(body).filter((key) => SECRET.test(key) || key === 'email' || key === 'users')).toEqual([]);
    expect(body.requests[0]).toEqual(expect.objectContaining({ id: 5, status: 'rejected' }));
});

test('4c item 4: a rejection reason is stored on the request, audited and echoed', async () => {
    const { writeAdminAudit } = jest.requireMock('@/lib/server/admin-audit');
    prisma.certificateRequest.findMany.mockResolvedValue([{ id: 5, status: 'pending', enrollmentId: 21 }]);
    const tx = {
        certificateRequest: {
            updateMany: jest.fn(async () => ({ count: 1 })),
            findUniqueOrThrow: jest.fn(async () => ({ id: 5, enrollmentId: 21, status: 'rejected', decidedAt: new Date(), decidedById: 1, enrollment: { id: 21 } })),
        },
        $executeRaw: jest.fn(async () => 1),
    };
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    const response = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: 5, decision: 'rejected', reason: 'ชั่วโมงเรียนไม่ครบ' }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).request).toEqual(expect.objectContaining({ status: 'rejected', reason: 'ชั่วโมงเรียนไม่ครบ' }));
    expect(tx.$executeRaw.mock.calls[0].slice(1)).toEqual(['ชั่วโมงเรียนไม่ครบ', 5]);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'REJECT', details: expect.objectContaining({ reason: 'ชั่วโมงเรียนไม่ครบ' }) }));
    const bad = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: 5, decision: 'rejected', reason: 'x'.repeat(501) }),
    }));
    expect(bad.status).toBe(400);
});


test('a missing certificate request returns coded 404 before a decision or audit', async () => {
    const { writeAdminAudit } = jest.requireMock('@/lib/server/admin-audit');
    prisma.certificateRequest.findMany.mockResolvedValueOnce([]);
    const response = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: 999999999, decision: 'approved' }),
    }));
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'CERTIFICATE_REQUEST_NOT_FOUND' } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});


test('certificate deletion during a decision returns coded 404 without DB details', async () => {
    prisma.certificateRequest.findMany.mockResolvedValueOnce([{ id: 5, status: 'pending' }]);
    prisma.$transaction.mockRejectedValueOnce({ code: 'P2025', message: 'private database detail' });
    const response = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: 5, decision: 'approved' }),
    }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'CERTIFICATE_REQUEST_NOT_FOUND', message: expect.any(String) } });
    expect(jest.requireMock('@/lib/server/admin-audit').writeAdminAudit).not.toHaveBeenCalled();
});

test.each([[true], [[5]], ['1e2'], [0], [-1], [1.5]])('certificate request ID %p is rejected before a query', async (requestId) => {
    const response = await PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId, decision: 'approved' }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'INVALID_CERTIFICATE_REQUEST_IDS' } });
    expect(prisma.certificateRequest.findMany).not.toHaveBeenCalled();
});

test.each(['approved', 'rejected'])('concurrent decisions with %s winning retain a single consistent decision', async (winner) => {
    const loser = winner === 'approved' ? 'rejected' : 'approved';
    const { writeAdminAudit } = jest.requireMock('@/lib/server/admin-audit');
    let status = 'pending';
    let reason;
    let issued = false;
    let reads = 0;
    let releaseReads;
    const bothRead = new Promise((resolve) => { releaseReads = resolve; });
    let enterTransaction;
    const transactionStarted = new Promise((resolve) => { enterTransaction = resolve; });

    // Both callers take their pending snapshot before the first transaction writes.
    prisma.certificateRequest.findMany.mockImplementation(async () => {
        reads += 1;
        if (reads === 2) releaseReads();
        return [{ id: 5, status: 'pending' }];
    });
    const current = () => ({ id: 5, enrollmentId: 21, status, decidedAt: new Date(), decidedById: 1, enrollment: { id: 21, userId: 70 } });
    const tx = {
        certificateRequest: {
            updateMany: jest.fn(async ({ where, data }) => {
                if (where.status !== status) return { count: 0 };
                status = data.status;
                return { count: 1 };
            }),
            findUnique: jest.fn(async () => current()),
            findUniqueOrThrow: jest.fn(async () => current()),
        },
        certificate: {
            findUnique: jest.fn(async () => null),
            create: jest.fn(async () => { issued = true; return { id: 11 }; }),
        },
        $executeRaw: jest.fn(async (_strings, value) => { reason = value; return 1; }),
    };
    let transactionTail = Promise.resolve();
    prisma.$transaction.mockImplementation((work) => {
        enterTransaction();
        const result = transactionTail.then(async () => {
            await bothRead;
            return work(tx);
        });
        transactionTail = result.catch(() => {});
        return result;
    });
    const decide = (decision) => PATCH(new Request('http://localhost/api/admin/courses/certificates', {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: 5, decision, reason: decision }),
    }));

    const first = decide(winner);
    await transactionStarted;
    const [won, lost] = await Promise.all([first, decide(loser)]);
    expect(won.status).toBe(200);
    expect(lost.status).toBe(409);
    expect(await lost.json()).toEqual({
        error: { code: 'CERTIFICATE_REQUEST_DECIDED', message: 'คำขอใบรับรองนี้ได้รับการพิจารณาแล้ว' },
    });
    expect(status).toBe(winner);
    expect(reason).toBe(winner);
    expect(issued).toBe(winner === 'approved');
    expect(writeAdminAudit).toHaveBeenCalledTimes(1);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: winner === 'approved' ? 'APPROVE' : 'REJECT' }));
});

test('unexpected certificate request errors log only name and code', async () => {
    prisma.certificateRequest.count.mockRejectedValueOnce(Object.assign(new Error('database detail'), { code: 'P2024', meta: { detail: 'fixture' } }));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await GET(new Request('http://localhost/api/admin/courses/certificates'));
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาดในระบบ' } });
        expect(log).toHaveBeenCalledWith('[admin/courses/certificates] request failed', { name: 'Error', code: 'P2024' });
    } finally {
        log.mockRestore();
    }
});
