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
            update: jest.fn(async () => ({ id: 5, enrollmentId: 21, status: 'rejected', decidedAt: new Date(), decidedById: 1, enrollment: { id: 21, organization_users: { users: FULL_USER } } })),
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
        certificateRequest: { update: jest.fn(async () => ({ id: 5, enrollmentId: 21, status: 'rejected', decidedAt: new Date(), decidedById: 1, enrollment: { id: 21 } })) },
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
