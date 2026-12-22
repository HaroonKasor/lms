/** @jest-environment node */
// 4c item 5: round batch enrolment through the round rules, with a dry run.
jest.mock('@/lib/prisma', () => {
    const db = { course: { findFirst: jest.fn() }, cohorts: { findFirst: jest.fn() }, user: { findMany: jest.fn() }, $transaction: jest.fn() };
    return { __esModule: true, default: db };
});
jest.mock('@/lib/course-authoring/service', () => ({
    canManageCourse: jest.requireActual('@/lib/course-authoring/service').canManageCourse,
    enrollInAuthoringRound: jest.fn(),
}));
jest.mock('@/lib/design-gaps/enrollment-service', () => ({ enrollInRound: jest.fn() }));

import prisma from '@/lib/prisma';
import { enrollInAuthoringRound } from '@/lib/course-authoring/service';
import { enrollInRound } from '@/lib/design-gaps/enrollment-service';
import { batchEnrollRound } from './batch-enroll';

const ADMIN = { uid: 1, role: 'admin', isAdmin: true };
const base = { session: ADMIN, organizationId: 8, courseId: 46, cohortId: 46 };

beforeEach(() => {
    jest.clearAllMocks();
    enrollInAuthoringRound.mockReset();
    enrollInAuthoringRound.mockResolvedValue({ id: 1, status: 'enrolled' });
    prisma.course.findFirst.mockResolvedValue({ id: 46, authoringType: 'CLASSROOM', createdById: 37 });
    prisma.cohorts.findFirst.mockResolvedValue({ id: 46 });
    prisma.user.findMany.mockResolvedValue([
        { id: 101, username: 'anna', email: 'anna@example.test', status: 'active' },
        { id: 102, username: 'ben', email: 'Ben@Example.test', status: 'active' },
        { id: 103, username: 'cat', email: 'cat@example.test', status: 'closed' },
    ]);
});

test('each row goes through the round service; per-row codes are returned', async () => {
    enrollInAuthoringRound
        .mockResolvedValueOnce({ id: 900, status: 'enrolled' })
        .mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ROUND_FULL' }));
    const result = await batchEnrollRound({ ...base, userKeys: ['anna', 'ben@example.test', 'cat', 'nobody'] });
    expect(result.rows).toEqual([
        { key: 'anna', userId: 101, result: 'enrolled', enrollmentId: 900 },
        { key: 'ben@example.test', userId: 102, result: 'error', code: 'ROUND_FULL' },
        { key: 'cat', userId: 103, result: 'error', code: 'USER_INACTIVE' },
        { key: 'nobody', result: 'error', code: 'USER_NOT_FOUND' },
    ]);
    expect(enrollInAuthoringRound).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 8, userId: 101, courseId: 46, cohortId: 46 }));
    // Exact keys only: username in / lower-cased email in, organization members, never a contains match.
    const { where } = prisma.user.findMany.mock.calls[0][0];
    expect(where.OR).toEqual([{ username: { in: ['anna', 'ben@example.test', 'cat', 'nobody'] } }, { email: { in: ['anna', 'ben@example.test', 'cat', 'nobody'] } }]);
    expect(where.organization_users).toEqual({ some: { organization_id: 8 } });
});

test('legacy (non-authoring) courses use the design-gaps round service', async () => {
    prisma.course.findFirst.mockResolvedValue({ id: 46, authoringType: null, createdById: 37 });
    enrollInRound.mockResolvedValue({ enrollment: { id: 5, status: 'pending' } });
    const result = await batchEnrollRound({ ...base, userKeys: ['anna'] });
    expect(result.rows[0]).toEqual(expect.objectContaining({ result: 'pending', enrollmentId: 5 }));
});

test('dryRun runs the same rules inside a transaction that is rolled back', async () => {
    const tx = { marker: 'tx' };
    let rolledBack = false;
    prisma.$transaction.mockImplementation(async (work) => { try { return await work(tx); } catch (error) { rolledBack = true; throw error; } });
    enrollInAuthoringRound.mockImplementation(async ({ prisma: db }) => {
        expect(db.marker).toBe('tx');
        await db.$transaction(async (inner) => expect(inner).toBe(tx));
        return { id: 901, status: 'enrolled' };
    });
    const result = await batchEnrollRound({ ...base, userKeys: ['anna'], dryRun: true });
    expect(rolledBack).toBe(true);
    expect(result).toEqual(expect.objectContaining({ dryRun: true, summary: { enrolled: 1 } }));
    expect(result.rows[0]).not.toHaveProperty('enrollmentId');
});

test('dryRun reports round group ineligibility without writing an enrolment', async () => {
    const tx = { marker: 'tx' };
    prisma.$transaction.mockImplementation(async (work) => {
        try { return await work(tx); } catch (error) { throw error; }
    });
    enrollInAuthoringRound.mockRejectedValue(Object.assign(new Error('group restricted'), { code: 'GROUP_RESTRICTED' }));
    const result = await batchEnrollRound({ ...base, userKeys: ['anna'], dryRun: true });
    expect(result).toEqual(expect.objectContaining({ dryRun: true, summary: { error: 1 }, rows: [{ key: 'anna', userId: 101, result: 'error', code: 'GROUP_RESTRICTED' }] }));
    expect(enrollInAuthoringRound).toHaveBeenCalledWith(expect.objectContaining({ cohortId: 46, userId: 101 }));
});

test("an instructor may batch only into their own course", async () => {
    await expect(batchEnrollRound({ ...base, session: { uid: 99, role: 'instructor', isAdmin: false }, userKeys: ['anna'] }))
        .rejects.toMatchObject({ status: 403, code: 'COURSE_FORBIDDEN' });
    await expect(batchEnrollRound({ ...base, session: { uid: 37, role: 'instructor', isAdmin: false }, userKeys: ['anna'] }))
        .resolves.toEqual(expect.objectContaining({ total: 1 }));
});

test.each([
    [{ userKeys: [] }, 'INVALID_USER_KEYS'],
    [{ userKeys: [5] }, 'INVALID_USER_KEYS'],
    [{ userKeys: Array.from({ length: 501 }, (_, i) => `u${i}`) }, 'INVALID_USER_KEYS'],
    [{ userKeys: ['a'], dryRun: 'yes' }, 'INVALID_DRY_RUN'],
    [{ userKeys: ['a'], cohortId: '46' }, 'INVALID_ROUND'],
])('%j → 400 %s', async (patch, code) => {
    await expect(batchEnrollRound({ ...base, ...patch })).rejects.toMatchObject({ status: 400, code });
});

test('a round of another course is 404', async () => {
    prisma.cohorts.findFirst.mockResolvedValue(null);
    await expect(batchEnrollRound({ ...base, userKeys: ['anna'] })).rejects.toMatchObject({ status: 404, code: 'ROUND_NOT_FOUND' });
});
