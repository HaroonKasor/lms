/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        enrollment: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
        course_reviews: { groupBy: jest.fn(async () => []) },
        learningProgress: { findFirst: jest.fn(async () => null) },
        $transaction: jest.fn(),
        notifications: { create: jest.fn() },
        $queryRaw: jest.fn(async () => []),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: jest.fn(async () => 1),
    listUserRoleCodes: jest.fn(async () => ['LEARNER']),
    resolveUserId: jest.fn(),
}));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({ contentByCourseId: {}, thumbnailByCourseId: {}, autoApproveByCourseId: {}, courseSettingsByCourseId: {} })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
    listContents: jest.fn(async () => []),
    evaluateLearnWindow: jest.fn(),
    evaluateRegisterWindow: jest.fn(),
}));
jest.mock('@/lib/server/notifications', () => ({ createAdminNotification: jest.fn(), createNotification: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => false), sendEnrollmentSuccessEmail: jest.fn() }));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueCertificate: jest.fn(), issueLegacyAutoCertificate: jest.fn(), requestCourseCertificate: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/learning-access', () => ({ evaluateEnrollmentLearningAccess: jest.fn(async () => ({ allowed: true })) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { evaluateEnrollmentLearningAccess } from '@/lib/server/learning-access';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { GET, PATCH } from './route';

const learner = { session: { uid: 7, role: 'learner', isAdmin: false }, response: null };

function row(status, progressRows = []) {
    return {
        id: 21, userId: 7, courseId: 46, cohort_id: 46, organization_id: 1, status, progressPercent: 30,
        enrolledAt: new Date('2026-01-01T00:00:00Z'), startedAt: new Date('2026-01-02T00:00:00Z'), completedAt: null,
        lastActivityAt: null, learningStartAt: null, learningEndAt: null,
        organization_users: { users: { id: 7, username: 'demo', email: 'demo@example.test', profile: null } },
        courses: { id: 46, title: 'คอร์ส', categoryId: null, hasCertificate: false, certificateMode: null, requiresApproval: true, authoringType: null, authoringCertificate: null, autoApproveCertificate: null, quizzes: [], categories: null, sections: [] },
        certificates: null,
        learning_progress: progressRows,
        quiz_attempts: [],
    };
}

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue(learner);
});

test.each([['rejected', 'REJECTED'], ['suspended', 'SUSPENDED']])('GET /api/enrollments sends %s as %s', async (dbStatus, legacy) => {
    prisma.enrollment.findMany.mockResolvedValue([row(dbStatus)]);
    const body = await (await GET(new Request('http://localhost/api/enrollments'))).json();
    expect(body[0].status).toBe(legacy);
});

test('a completed progress row does not turn a rejected request into COMPLETED', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row('rejected', [{ id: 1, sectionId: 5, status: 'completed', progressPercent: 100, success: true, completion: true, scoreRaw: null, scoreScaled: null }])]);
    const body = await (await GET(new Request('http://localhost/api/enrollments'))).json();
    expect(body[0].status).toBe('REJECTED');
});

test.each(['rejected', 'suspended', 'cancelled'])('a learner cannot PATCH a %s enrolment back to learning', async (dbStatus) => {
    prisma.enrollment.findUnique.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: dbStatus, progressPercent: 0, completedAt: null });
    const response = await PATCH(new Request('http://localhost/api/enrollments', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 21, status: 'LEARNING', progress: 50 }),
    }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('INVALID_ENROLLMENT_STATUS');
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
});

test('GET /api/enrollments returns round, cover, level, minutes and media clip counts', async () => {
    const media = row('in_progress');
    media.cohorts = { id: 46, name: 'รอบ 1' };
    media.courses = { ...media.courses, coverImagePath: '/images/c.png', level: 'beginner', estimatedMinutes: 30, mediaCourseId: 5, mediaCourse: { items: [{ mediaItemId: 1 }, { mediaItemId: 2 }] } };
    prisma.enrollment.findMany.mockResolvedValue([media]);
    prisma.mediaProgress = { findMany: jest.fn(async () => [{ userId: 7, mediaCourseId: 5, mediaItemId: 2 }]) };
    const [item] = await (await GET(new Request('http://localhost/api/enrollments'))).json();
    expect(item).toEqual(expect.objectContaining({ roundName: 'รอบ 1', coverUrl: '/images/c.png', mediaCourseId: 5, level: 'beginner', estimatedMinutes: 30, media: { clipsDone: 1, clipsTotal: 2 } }));
    expect(item.course.mediaCourse).toBeUndefined();
    expect(item.courses.mediaCourse).toBeUndefined();
    const select = prisma.enrollment.findMany.mock.calls[0][0].select;
    expect(select.cohorts).toEqual({ select: { id: true, name: true } });
    expect(select.courses.select.mediaCourseId).toBe(true);
});

describe('QA round 2 F1: learners cannot self-complete through PATCH', () => {
    const patch = (body) => PATCH(new Request('http://localhost/api/enrollments', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    beforeEach(() => {
        prisma.enrollment.findUnique.mockResolvedValue({ id: 21, userId: 7, courseId: 46, status: 'in_progress', progressPercent: 10, completedAt: null });
        prisma.enrollment.updateMany.mockReset();
    });

    function mockEnrollmentState(initial) {
        const current = { ...initial };
        prisma.enrollment.findUnique.mockImplementation(async () => ({ ...current }));
        prisma.enrollment.updateMany.mockImplementation(async ({ where, data }) => {
            if (
                !where.status.in.includes(current.status)
                || where.completedAt !== current.completedAt
                || (where.startedAt === null && current.startedAt !== null)
                || (where.startedAt?.not === null && current.startedAt === null)
            ) return { count: 0 };
            Object.assign(current, data);
            return { count: 1 };
        });
        return current;
    }

    test.each([
        [{ id: 21, status: 'COMPLETED' }, 'STATUS_SERVER_ONLY'],
        [{ id: 21, status: 'completed' }, 'STATUS_SERVER_ONLY'],
        [{ id: 21, status: 'APPROVED' }, 'STATUS_SERVER_ONLY'],
        [{ id: 21, progress: 100 }, 'PROGRESS_SERVER_ONLY'],
        [{ id: 21, progress: '100' }, 'PROGRESS_SERVER_ONLY'],
        [{ id: 21, status: 'LEARNING', progress: 100 }, 'PROGRESS_SERVER_ONLY'],
    ])('learner PATCH %j is refused with %s and nothing is written', async (body, code) => {
        const response = await patch(body);
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe(code);
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(prisma.enrollment.updateMany).not.toHaveBeenCalled();
    });

    test('the one learner transition kept is "start learning"', async () => {
        const current = mockEnrollmentState({ ...row('enrolled'), startedAt: null });
        const response = await patch({ id: 21, status: 'LEARNING' });
        expect(response.status).toBe(200);
        expect(prisma.enrollment.updateMany).toHaveBeenCalledWith({
            where: { id: 21, userId: 7, status: { in: ['enrolled', 'in_progress'] }, completedAt: null, startedAt: null },
            data: { status: 'in_progress', startedAt: expect.any(Date) },
        });
        expect(current.status).toBe('in_progress');
        const { where, select } = prisma.enrollment.findUnique.mock.calls[1][0];
        expect(where).toEqual({ id: 21, userId: 7 });
        expect(select.courses.select.coverImagePath).toBe(false);
        expect(select.courses.select.sections.select.asset.select.storagePath).toBe(false);
        expect(select.certificates.select.certificateUrl).toBe(false);
        expect(select.organization_users.select.users.select).not.toHaveProperty('email');
    });

    test('a learner LEARNING PATCH preserves a completion committed after the initial read', async () => {
        const completedAt = new Date('2026-01-03T00:00:00Z');
        const current = mockEnrollmentState(row('in_progress'));
        evaluateEnrollmentLearningAccess.mockImplementationOnce(async () => {
            Object.assign(current, { status: 'completed', progressPercent: 100, completedAt });
            return { allowed: true };
        });

        const response = await patch({ id: 21, status: 'LEARNING' });
        expect(response.status).toBe(200);
        expect(current).toMatchObject({ status: 'completed', progressPercent: 100, completedAt });
        expect((await response.json()).enrollment).toMatchObject({
            status: 'COMPLETED', progress: 100, completedAt: completedAt.toISOString(),
        });
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });

    test.each([
        ['suspended', 'SUSPENDED'],
        ['rejected', 'REJECTED'],
        ['cancelled', 'CANCELLED'],
    ])('a learner LEARNING PATCH preserves a concurrent admin change to %s', async (dbStatus, legacyStatus) => {
        const current = mockEnrollmentState({ ...row('enrolled'), startedAt: null });
        evaluateEnrollmentLearningAccess.mockImplementationOnce(async () => {
            current.status = dbStatus;
            return { allowed: true };
        });

        const response = await patch({ id: 21, status: 'LEARNING' });
        expect(response.status).toBe(200);
        expect(current).toMatchObject({ status: dbStatus, startedAt: null });
        expect((await response.json()).enrollment.status).toBe(legacyStatus);
    });

    test('repeating a learner LEARNING PATCH preserves the first startedAt', async () => {
        const firstStart = new Date('2026-01-03T00:00:00Z');
        const current = mockEnrollmentState({ ...row('enrolled'), startedAt: null });

        jest.useFakeTimers({ now: firstStart.getTime() });
        try {
            const firstResponse = await patch({ id: 21, status: 'LEARNING' });
            expect(firstResponse.status).toBe(200);
            expect(current).toMatchObject({ status: 'in_progress', startedAt: firstStart });

            jest.setSystemTime(Date.parse('2026-01-04T00:00:00Z'));
            const repeatedResponse = await patch({ id: 21, status: 'LEARNING' });
            expect(repeatedResponse.status).toBe(200);
            expect(current.startedAt).toEqual(firstStart);
        } finally {
            jest.useRealTimers();
        }
    });

    test('a learner LEARNING PATCH is a no-op for an already completed enrollment', async () => {
        const completed = { ...row('completed'), progressPercent: 100, completedAt: new Date('2026-01-03T00:00:00Z') };
        prisma.enrollment.findUnique.mockResolvedValue(completed);
        const response = await patch({ id: 21, status: 'LEARNING' });
        expect(response.status).toBe(200);
        expect((await response.json()).enrollment).toMatchObject({
            status: 'COMPLETED', progress: 100, completedAt: completed.completedAt.toISOString(),
        });
        expect(prisma.enrollment.updateMany).not.toHaveBeenCalled();
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
    });

    test('admin manual completion is allowed and audited', async () => {
        requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
        prisma.$transaction.mockImplementationOnce(async (work) => work(prisma));
        prisma.$queryRaw.mockResolvedValueOnce([row('in_progress')]);
        prisma.enrollment.update.mockResolvedValue({ ...row('completed'), cohorts: null });
        const response = await patch({ id: 21, status: 'COMPLETED' });
        expect(response.status).toBe(200);
        expect(prisma.enrollment.update.mock.calls[0][0].data).toEqual(expect.objectContaining({ status: 'completed', progressPercent: 100 }));
        const select = prisma.enrollment.update.mock.calls[0][0].select;
        expect(select.courses.select.sections.select.asset.select.storagePath).toBe(false);
        expect(select.certificates.select.certificateUrl).toBe(false);
        expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
        expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.enrollment.update.mock.invocationCallOrder[0]);
        expect(prisma.notifications.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'COURSE_COMPLETED' }) }));
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'COMPLETE', entity: 'ENROLLMENT', entityId: 21, actorUserId: 1 }));
    });

    test('admin completion emits one event when concurrent PATCH requests both read the old enrollment', async () => {
        requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
        let current = row('in_progress');
        const tx = {
            learningProgress: { findFirst: jest.fn(async () => null) },
            $queryRaw: jest.fn(async () => [current]),
            enrollment: { update: jest.fn(async ({ data }) => {
                current = { ...current, ...data };
                return current;
            }) },
            notifications: { create: jest.fn() },
        };
        let tail = Promise.resolve();
        prisma.$transaction.mockImplementation((work) => {
            const transaction = tail.then(() => work(tx));
            tail = transaction;
            return transaction;
        });

        const responses = await Promise.all([patch({ id: 21, status: 'COMPLETED' }), patch({ id: 21, status: 'COMPLETED' })]);
        expect(responses.map((response) => response.status)).toEqual([200, 200]);
        expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
        expect(tx.enrollment.update.mock.calls[1][0].data).not.toHaveProperty('completedAt');
        expect(tx.notifications.create).toHaveBeenCalledTimes(1);
        expect(requestCourseCertificate).toHaveBeenCalledTimes(1);
        expect(requestCourseCertificate).toHaveBeenCalledWith(tx, expect.objectContaining({ status: 'completed' }));
    });

    test('legacy certificate gating runs in the admin completion transaction', async () => {
        requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
        const prior = row('in_progress');
        const tx = {
            $queryRaw: jest.fn(async () => [prior]),
            enrollment: { update: jest.fn(async ({ data }) => ({
                ...prior, ...data, courses: { ...prior.courses, hasCertificate: true, certificateMode: 'auto' },
            })) },
            learningProgress: { findFirst: jest.fn(async () => null) },
            user: { findUnique: jest.fn(async () => ({ id: 7, username: 'learner' })) },
            notifications: { create: jest.fn() },
        };
        prisma.$transaction.mockImplementationOnce(async (work) => work(tx));
        issueLegacyAutoCertificate.mockResolvedValueOnce({ pending: true, issued: false });

        expect((await patch({ id: 21, status: 'COMPLETED' })).status).toBe(200);
        expect(issueLegacyAutoCertificate).toHaveBeenCalledWith(tx, expect.objectContaining({ id: 21 }));
        expect(tx.user.findUnique.mock.calls[0][0].select).not.toHaveProperty('email');
        expect(tx.notifications.create.mock.calls.map(([call]) => call.data.type)).toEqual(['COURSE_COMPLETED']);
    });

    test('admin completion sees a concurrent learner completion under the lock', async () => {
        requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
        const completed = { ...row('completed'), completedAt: new Date(1000) };
        prisma.$transaction.mockImplementationOnce(async (work) => work(prisma));
        prisma.$queryRaw.mockResolvedValueOnce([completed]);
        prisma.enrollment.update.mockResolvedValueOnce(completed);
        const response = await patch({ id: 21, status: 'COMPLETED' });
        expect(response.status).toBe(200);
        expect(prisma.enrollment.update.mock.calls[0][0].data).not.toHaveProperty('completedAt');
        expect(prisma.notifications.create).not.toHaveBeenCalled();
        expect(requestCourseCertificate).not.toHaveBeenCalled();
    });
});

test('QA round 2 F15: GET /api/enrollments carries no username or email', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row('in_progress')]);
    const body = await (await GET(new Request('http://localhost/api/enrollments'))).json();
    expect(body[0].learner).not.toHaveProperty('email');
    expect(body[0].learner).not.toHaveProperty('username');
    const users = prisma.enrollment.findMany.mock.calls[0][0].select.organization_users.select.users.select;
    expect(users).not.toHaveProperty('email');
    expect(users).not.toHaveProperty('username');
});

test('4c item 4: a rejected learner sees the stored reason; other rows carry none', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row('rejected'), { ...row('in_progress'), id: 22, courseId: 47, courses: { ...row('in_progress').courses, id: 47 } }]);
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 21, statusReason: 'รอบนี้รับเฉพาะพนักงานฝ่ายบัญชี' }]);
    const body = await (await GET(new Request('http://localhost/api/enrollments'))).json();
    const rejected = body.find((item) => item.status === 'REJECTED');
    expect(rejected.statusReason).toBe('รอบนี้รับเฉพาะพนักงานฝ่ายบัญชี');
    expect(body.find((item) => item.status !== 'REJECTED').statusReason).toBeNull();
});

test('scope=all is server-paged and filters the organisation enrolment work table', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row('pending')]);
    prisma.enrollment.count.mockResolvedValue(17);
    const response = await GET(new Request('http://localhost/api/enrollments?scope=all&courseId=46&roundId=46&status=pending&q=%E0%B8%84&page=2&pageSize=10'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expect.objectContaining({ page: 2, pageSize: 10, total: 17, items: [expect.objectContaining({ id: 21 })] }));
    const options = prisma.enrollment.findMany.mock.calls.at(-1)[0];
    expect(options).toEqual(expect.objectContaining({ skip: 10, take: 10, where: expect.objectContaining({ organization_id: 1, courseId: 46, cohort_id: 46, status: 'pending' }) }));
    expect(options.where.AND[0].OR).toHaveLength(2);
});

test('an instructor scope=all query is still constrained to courses they own', async () => {
    requireSession.mockResolvedValue({ session: { uid: 37, role: 'instructor', isAdmin: false }, response: null });
    prisma.enrollment.findMany.mockResolvedValue([row('pending')]);
    prisma.enrollment.count.mockResolvedValue(1);
    await GET(new Request('http://localhost/api/enrollments?scope=all&page=1&pageSize=25'));
    expect(prisma.enrollment.findMany.mock.calls.at(-1)[0].where).toEqual(expect.objectContaining({ courses: { createdById: 37 } }));
});

test.each(['page=0', 'pageSize=101', 'roundId=nope', 'status=bogus'])('scope=all rejects invalid paging/filter %s with a coded Thai error', async (query) => {
    const response = await GET(new Request(`http://localhost/api/enrollments?scope=all&${query}`));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(/[฀-๿]/);
});
