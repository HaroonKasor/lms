/** @jest-environment node */
// POST /api/content/progress is browser-reported: it may move resume/in-progress
// state, never complete or un-complete a section or the enrolment
// (QA round 2 F1 follow-up: a second self-complete path next to the PATCH).

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findUnique: jest.fn(), findFirst: jest.fn() },
        section: { findUnique: jest.fn(), findFirst: jest.fn() },
        course: { findUnique: jest.fn() },
        enrollment: { findFirst: jest.fn(), update: jest.fn(async () => ({})) },
        learningProgress: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
        notifications: { create: jest.fn() },
        $queryRaw: jest.fn(),
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/server/compat-db', () => ({ findCourseIdByContentId: jest.fn(async () => null) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/learning-access', () => ({ evaluateEnrollmentLearningAccess: jest.fn(async () => ({ allowed: true })) }));

import prisma from '@/lib/prisma';
import { listLearningProgress, listXapiStatements, upsertLearningProgress } from './learning-db';

const ENROLLMENT = { id: 21, userId: 7, courseId: 46, organization_id: 1, status: 'in_progress', progressPercent: 10, completedAt: null, startedAt: new Date(), lastActivityAt: null };
const echoRow = async ({ data }) => ({ id: 900, ...data, enrollments: { userId: 7 } });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ id: 7, username: 'learner', email: 'l@example.test' });
    prisma.section.findUnique.mockResolvedValue({ courseId: 46 });
    prisma.section.findFirst.mockResolvedValue({ id: 46 });
    prisma.enrollment.findFirst.mockResolvedValue({ ...ENROLLMENT });
    prisma.course.findUnique.mockResolvedValue({ title: 'Fixture course' });
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
    prisma.$queryRaw.mockImplementation(async () => [await prisma.enrollment.findFirst()]);
    prisma.enrollment.update.mockResolvedValue({});
    prisma.learningProgress.create.mockImplementation(echoRow);
    prisma.learningProgress.update.mockImplementation(echoRow);
});

const claim = (extra) => upsertLearningProgress({ contentId: '46', userId: 7, sectionId: 46, clientReported: true, ...extra });

test.each([
    [{ status: 'COMPLETED', progress: 100, completion: true }],
    [{ status: 'completed', progress: 100, success: true, completion: true }],
    [{ status: 'PASSED', progress: 100 }],
])('a completion claim %j leaves the section in progress and the enrolment untouched', async (extra) => {
    prisma.learningProgress.findFirst.mockResolvedValue(null);
    const { meta } = await claim(extra);
    const written = prisma.learningProgress.create.mock.calls[0][0].data;
    expect(written.status).not.toBe('completed');
    expect(Number(written.progressPercent)).toBeLessThan(100);
    expect(meta.transitionedToCompleted).toBe(false);
    const enrollmentData = prisma.enrollment.update.mock.calls[0][0].data;
    expect(enrollmentData).not.toHaveProperty('status', 'completed');
    expect(enrollmentData).not.toHaveProperty('progressPercent');
    expect(enrollmentData).not.toHaveProperty('completedAt');
});

test('a failure or in-progress claim cannot un-complete a server-completed section or enrolment', async () => {
    prisma.enrollment.findFirst.mockResolvedValue({ ...ENROLLMENT, status: 'completed', progressPercent: 100, completedAt: new Date() });
    prisma.learningProgress.findFirst.mockResolvedValue({ id: 900, status: 'completed', progressPercent: 100, completion: true, currentTime: 600, duration: 600 });
    for (const extra of [{ status: 'FAILED', progress: 0 }, { status: 'LEARNING', progress: 5 }]) {
        await claim(extra);
    }
    for (const call of prisma.learningProgress.update.mock.calls) expect(call[0].data.status).toBe('completed');
    for (const call of prisma.enrollment.update.mock.calls) {
        expect(call[0].data).not.toHaveProperty('completedAt');
        expect(call[0].data).not.toHaveProperty('status');
        expect(call[0].data).not.toHaveProperty('progressPercent');
    }
});

test('resume position still moves forward', async () => {
    prisma.learningProgress.findFirst.mockResolvedValue({ id: 900, status: 'in_progress', progressPercent: 10, currentTime: 30, duration: 600 });
    await claim({ status: 'LEARNING', progress: 20, currentTime: 120, duration: 600 });
    expect(prisma.learningProgress.update.mock.calls[0][0].data).toEqual(expect.objectContaining({ status: 'in_progress', currentTime: 120 }));
});

test('server-side callers (xAPI with TinCan on) keep their completion behaviour', async () => {
    prisma.learningProgress.findFirst.mockResolvedValue(null);
    const { meta } = await upsertLearningProgress({ contentId: '46', userId: 7, sectionId: 46, status: 'COMPLETED', progress: 100, completion: true });
    expect(prisma.learningProgress.create.mock.calls[0][0].data.status).toBe('completed');
    expect(meta.transitionedToCompleted).toBe(true);
    expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(prisma.notifications.create).toHaveBeenCalledTimes(1);
    expect(prisma.notifications.create.mock.calls[0][0].data.type).toBe('COURSE_COMPLETED');
});

test('an xAPI completion racing a quiz sees the committed date and sends no duplicate', async () => {
    const completedAt = new Date(1000);
    prisma.$queryRaw.mockResolvedValueOnce([{ ...ENROLLMENT, status: 'completed', completedAt }]);
    prisma.learningProgress.findFirst.mockResolvedValue(null);
    const result = await upsertLearningProgress({
        contentId: '46', userId: 7, sectionId: 46, status: 'COMPLETED', completion: true,
    });
    expect(result.meta.transitionedToCompleted).toBe(false);
    expect(prisma.notifications.create).not.toHaveBeenCalled();
    expect(prisma.enrollment.update.mock.calls[0][0].data).not.toHaveProperty('completedAt');
});

test('later xAPI failure cannot clear completedAt or send a second completion notice', async () => {
    const completedAt = new Date(1000);
    prisma.$queryRaw.mockResolvedValueOnce([{ ...ENROLLMENT, status: 'completed', completedAt }]);
    await upsertLearningProgress({ contentId: '46', userId: 7, sectionId: 46, status: 'FAILED' });
    expect(prisma.enrollment.update.mock.calls[0][0].data).toMatchObject({ status: 'completed' });
    expect(prisma.enrollment.update.mock.calls[0][0].data).not.toHaveProperty('completedAt');
    expect(prisma.notifications.create).not.toHaveBeenCalled();
});

describe('exact user resolution (no fuzzy fallback)', () => {
    test('progress is written only for the session user id; an unknown id resolves nobody', async () => {
        prisma.user.findUnique.mockResolvedValue(null);
        const result = await upsertLearningProgress({ contentId: '46', userId: 999, sectionId: 46, status: 'LEARNING', clientReported: true });
        expect(result.reason).toBe('USER_NOT_FOUND');
        expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 999 } }));
        expect(prisma.user.findFirst).not.toHaveBeenCalled();
        expect(prisma.learningProgress.create).not.toHaveBeenCalled();
        expect(prisma.learningProgress.update).not.toHaveBeenCalled();
    });

    test.each([['demo-learner'], ['l@example.test'], [''], [null], ['7 OR 1=1']])('a non-id key %j resolves nobody (no username/email/contains lookup)', async (key) => {
        const result = await upsertLearningProgress({ contentId: '46', userId: key, sectionId: 46, status: 'LEARNING', clientReported: true });
        expect(result.reason).toBe('USER_NOT_FOUND');
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    test('listing progress without a user returns nothing, never every learner', async () => {
        expect(await listLearningProgress({ contentId: '46', sectionId: 46 })).toEqual([]);
    });

    test('a learner lists only statements whose actor_id is theirs', async () => {
        prisma.xapiStatement = { findMany: jest.fn(async () => []) };
        await listXapiStatements({ contentId: '46', actor: '', actorUserId: 7, limit: 10 });
        expect(prisma.xapiStatement.findMany.mock.calls[0][0].where.actorId).toBe(BigInt(7));
    });
});

test('a first progress row without success/completion flags is created with false, not null (NOT NULL columns)', async () => {
    prisma.learningProgress.findFirst.mockResolvedValue(null);
    await upsertLearningProgress({ contentId: '46', userId: 7, sectionId: 46, status: 'LEARNING', progress: 10, clientReported: true });
    const data = prisma.learningProgress.create.mock.calls[0][0].data;
    expect(data.success).toBe(false);
    expect(data.completion).toBe(false);
});
