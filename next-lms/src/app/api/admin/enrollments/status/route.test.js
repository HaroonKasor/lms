/** @jest-environment node */
// 4c item 4: PATCH /api/admin/enrollments/status — audit, reason, owning instructor.
jest.mock('@/lib/prisma', () => {
    const db = { enrollment: { findMany: jest.fn(), update: jest.fn(async () => ({})) }, $executeRaw: jest.fn(async () => 1) };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/service', () => ({ approveRoundEnrollment: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { approveRoundEnrollment } from '@/lib/course-authoring/service';
import { PATCH } from './route';

const ADMIN = { uid: 1, role: 'admin', isAdmin: true };
const INSTRUCTOR = { uid: 37, role: 'instructor', isAdmin: false };
const patch = (body) => PATCH(new Request('http://localhost/api/admin/enrollments/status', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
const row = (id, status, extra = {}) => ({ id, status, userId: 100 + id, courseId: 46, cohort_id: 46, cohorts: null, ...extra });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: ADMIN, response: null });
});

test('every change is audited with from/to/reason, and the reason is stored', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(1, 'pending'), row(2, 'pending', { cohorts: { id: 46 } })]);
    const response = await patch({ ids: [1, 2], status: 'rejected', reason: '  ไม่ตรงกลุ่มเป้าหมาย ' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, updated: 2, skipped: [] });
    expect(writeAdminAudit).toHaveBeenCalledTimes(2);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'REJECT', entity: 'ENROLLMENT', entityId: 1, details: expect.objectContaining({ from: 'pending', to: 'rejected', reason: 'ไม่ตรงกลุ่มเป้าหมาย', learnerId: 101 }) }));
    const reasonWrites = prisma.$executeRaw.mock.calls.map((call) => call.slice(1));
    expect(reasonWrites).toEqual([['ไม่ตรงกลุ่มเป้าหมาย', 1], ['ไม่ตรงกลุ่มเป้าหมาย', 2]]);
});

test('approving a pending round request goes through the round approval (seats, window)', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(3, 'pending', { cohorts: { id: 46 } })]);
    await patch({ ids: [3], status: 'enrolled' });
    expect(approveRoundEnrollment).toHaveBeenCalledTimes(1);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'APPROVE' }));
});

test('the owning instructor may approve/reject pending requests in their own courses only', async () => {
    requireSession.mockResolvedValue({ session: INSTRUCTOR, response: null });
    prisma.enrollment.findMany.mockResolvedValue([row(4, 'pending')]);
    expect((await patch({ ids: [4], status: 'rejected' })).status).toBe(200);
    expect(prisma.enrollment.findMany.mock.calls[0][0].where).toEqual(expect.objectContaining({ courses: { createdById: 37 } }));

    // Another instructor's enrolment is simply not found: nothing changes.
    prisma.enrollment.findMany.mockResolvedValue([]);
    const foreign = await patch({ ids: [99], status: 'rejected' });
    expect(foreign.status).toBe(404);
    expect((await foreign.json()).error.code).toBe('ENROLLMENT_NOT_FOUND');

    // Instructors cannot suspend, and cannot re-enrol non-pending rows.
    expect((await patch({ ids: [4], status: 'suspended' })).status).toBe(400);
    prisma.enrollment.findMany.mockResolvedValue([row(5, 'suspended')]);
    expect(await (await patch({ ids: [5], status: 'enrolled' })).json()).toEqual({ success: true, updated: 0, skipped: [{ id: 5, from: 'suspended', reason: 'INSTRUCTOR_PENDING_ONLY' }] });
});

test('a disallowed transition explains the skipped source status', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(6, 'completed')]);
    const body = await (await patch({ ids: [6], status: 'rejected' })).json();
    expect(body).toEqual({ success: true, updated: 0, skipped: [{ id: 6, from: 'completed', reason: 'INVALID_TRANSITION' }] });
});

test('a partly foreign id list changes nothing (all-or-nothing scope)', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(1, 'pending')]);
    expect((await patch({ ids: [1, 2], status: 'rejected' })).status).toBe(404);
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test.each([
    [{ ids: ['1'], status: 'rejected' }, 'INVALID_IDS'],
    [{ ids: [], status: 'rejected' }, 'INVALID_IDS'],
    [{ ids: [1], status: 'completed' }, 'INVALID_STATUS'],
    [{ ids: [1], status: 'rejected', reason: 'x'.repeat(501) }, 'INVALID_REASON'],
    [{ ids: [1], status: 'rejected', reason: 5 }, 'INVALID_REASON'],
    [{ ids: [1], status: 'rejected', role: 'admin' }, 'UNKNOWN_FIELD'],
])('%j → 400 %s', async (body, code) => {
    const response = await patch(body);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(code);
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
});

test('QA round 3 N14: the reason is stored as plain text with control characters stripped', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(1, 'pending')]);
    await patch({ ids: [1], status: 'rejected', reason: 'line1\r\nline2\u0000\u0007 <b>x</b>' });
    expect(prisma.$executeRaw.mock.calls[0][1]).toBe('line1\nline2 <b>x</b>');
});
