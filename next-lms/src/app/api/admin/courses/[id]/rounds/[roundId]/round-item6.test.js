/** @jest-environment node */
// 4c item 6: seatsTaken, cancelled enrolments vs round deletion, EXAM attempts.
jest.mock('@/lib/prisma', () => {
    const db = {
        cohorts: { findFirst: jest.fn(), delete: jest.fn(async () => ({})) },
        enrollment: { count: jest.fn(), groupBy: jest.fn(), updateMany: jest.fn(async () => ({ count: 2 })) },
    };
    db.$transaction = jest.fn(async (work) => work(db));
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    ...jest.requireActual('@/lib/course-authoring/route-utils'),
    authoringRequest: jest.fn(async () => ({ organizationId: 1, session: { uid: 1, isAdmin: true } })),
    managedCourse: jest.fn(async () => ({ id: 2, authoringType: 'EXAM' })),
}));

import prisma from '@/lib/prisma';
import { validateExamSettings } from '@/lib/course-authoring/rules';
import { DELETE, GET } from './route';

const ctx = { params: Promise.resolve({ id: '2', roundId: '4' }) };

beforeEach(() => {
    jest.clearAllMocks();
    prisma.cohorts.findFirst.mockResolvedValue({ id: 4, course_id: 2, max_learners: 10 });
});

test('a round reports seatsTaken from active statuses only', async () => {
    prisma.enrollment.groupBy.mockResolvedValue([{ cohort_id: 4, _count: { _all: 3 } }]);
    const body = await (await GET(new Request('http://localhost/x'), ctx)).json();
    expect(body.round.seatsTaken).toBe(3);
    expect(prisma.enrollment.groupBy.mock.calls[0][0].where.status).toEqual({ in: ['enrolled', 'in_progress', 'pending'] });
});

test('only cancelled enrolments: the round is deleted and they are detached', async () => {
    prisma.enrollment.count.mockResolvedValue(0);
    const response = await DELETE(new Request('http://localhost/x', { method: 'DELETE' }), ctx);
    expect(response.status).toBe(200);
    expect(prisma.enrollment.count.mock.calls[0][0].where).toEqual({ cohort_id: 4, status: { not: 'cancelled' } });
    expect(prisma.enrollment.updateMany).toHaveBeenCalledWith({ where: { cohort_id: 4, status: 'cancelled' }, data: { cohort_id: null } });
    expect(prisma.cohorts.delete).toHaveBeenCalledWith({ where: { id: 4 } });
});

test('any other enrolment still blocks deletion', async () => {
    prisma.enrollment.count.mockResolvedValue(1);
    const response = await DELETE(new Request('http://localhost/x', { method: 'DELETE' }), ctx);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(prisma.cohorts.delete).not.toHaveBeenCalled();
    expect(prisma.enrollment.updateMany).not.toHaveBeenCalled();
});

test('EXAM rounds may set an attempt limit of 1-100; default 1', () => {
    const base = { examSetId: 3, timeLimitMin: 30, warningTimeMin: 5, passMark: 60 };
    expect(validateExamSettings({ ...base, attempts: 3 }, { roundAttempts: true }).attempts).toBe(3);
    expect(validateExamSettings(base, { roundAttempts: true }).attempts).toBe(1);
    expect(() => validateExamSettings({ ...base, attempts: 0 }, { roundAttempts: true })).toThrow(expect.objectContaining({ code: 'INVALID_ATTEMPTS' }));
    expect(() => validateExamSettings({ ...base, attempts: '2' }, { roundAttempts: true })).toThrow(expect.objectContaining({ field: 'attempts' }));
    // A pre-test (no roundAttempts) still ignores attempts.
    expect(validateExamSettings({ ...base, attempts: 9 }).attempts).toBe(1);
});
