/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { enrollment: { findFirst: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => undefined) }));
jest.mock('@/lib/design-gaps/enrollment-service', () => ({
    CANCELLABLE_STATUSES: ['enrolled', 'in_progress', 'pending'],
    cancelEnrollment: jest.fn(async (tx, enrollment) => ({ id: enrollment.id, courseId: enrollment.courseId, status: 'cancelled', progressPercent: 0, userId: enrollment.userId })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { cancelEnrollment } from '@/lib/design-gaps/enrollment-service';
import { POST } from './route';

const THAI = /[฀-๿]/;
const cancel = (id) => POST(new Request(`http://localhost/api/enrollments/${id}/cancel`, { method: 'POST' }), { params: Promise.resolve({ id }) });
let claimCount = 1;

beforeEach(() => {
    jest.clearAllMocks();
    claimCount = 1;
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 21n, userId: 7n, courseId: 46n, status: 'in_progress' });
    prisma.$transaction.mockImplementation(async (work) => work({ enrollment: { updateMany: jest.fn(async () => ({ count: claimCount })) } }));
});

test.each(['abc', '0', '-1', '1.5', '1e3', '99999999999999999999', ''])('an invalid id %p is 400 INVALID_ID without a database call', async (id) => {
    const response = await cancel(id);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe('INVALID_ID');
    expect(body.error.message).toMatch(THAI);
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});

test('the owner cancels an active enrolment; the action is audited', async () => {
    const response = await cancel('21');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, enrollment: { id: 21, courseId: 46, status: 'cancelled', progressPercent: 0 } });
    expect(cancelEnrollment).toHaveBeenCalled();
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CANCEL', entity: 'ENROLLMENT', actorUserId: 7 }));
});

test.each([
    ['cancelled', 'ENROLLMENT_ALREADY_CANCELLED'],
    ['completed', 'ENROLLMENT_COMPLETED'],
    ['rejected', 'INVALID_ENROLLMENT_STATUS'],
    ['suspended', 'INVALID_ENROLLMENT_STATUS'],
    ['dropped', 'INVALID_ENROLLMENT_STATUS'],
])('a %s enrolment is a coded 409 %s', async (status, code) => {
    prisma.enrollment.findFirst.mockResolvedValue({ id: 21n, userId: 7n, courseId: 46n, status });
    const response = await cancel('21');
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe(code);
    expect(body.error.message).toMatch(THAI);
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('losing a concurrent cancel race is 409, nothing is cleared', async () => {
    claimCount = 0;
    const response = await cancel('21');
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('ENROLLMENT_ALREADY_CANCELLED');
    expect(cancelEnrollment).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('someone else cannot cancel; unknown ids are 404', async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 21n, userId: 8n, courseId: 46n, status: 'in_progress' });
    expect((await cancel('21')).status).toBe(403);
    prisma.enrollment.findFirst.mockResolvedValueOnce(null);
    expect((await cancel('22')).status).toBe(404);
});

test('a database failure is a coded 500, not an unhandled error', async () => {
    prisma.enrollment.findFirst.mockRejectedValueOnce(new Error('db down'));
    const response = await cancel('21');
    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe('INTERNAL_ERROR');
});

test('an audit failure does not undo a completed cancel', async () => {
    writeAdminAudit.mockRejectedValueOnce(new Error('audit down'));
    expect((await cancel('21')).status).toBe(200);
});
