/** @jest-environment node */
// 4c item 3: round learners — real statuses, q/status filters, paging, scores.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        cohorts: { findFirst: jest.fn() },
        enrollment: { count: jest.fn(), findMany: jest.fn() },
        quizAttempt: { groupBy: jest.fn() },
    },
}));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    authoringRequest: jest.fn(async () => ({ organizationId: 1, session: { uid: 9, isAdmin: true } })),
    managedCourse: jest.fn(async () => ({ id: 2, preTestConfig: { examSetId: 5 }, postTestConfig: { examSetId: 6 } })),
    respondAuthoringError: jest.requireActual('@/lib/course-authoring/route-utils').respondAuthoringError,
}));
jest.mock('@/lib/course-authoring/service', () => ({ ...jest.requireActual('@/lib/course-authoring/service') }));

import prisma from '@/lib/prisma';
import { GET } from './route';

const get = (query = '') => GET(new Request(`http://localhost/x${query}`), { params: Promise.resolve({ id: '2', roundId: '4' }) });
const row = (id, status, extra = {}) => ({ id, userId: id + 100, status, progressPercent: 0, startedAt: null, lastActivityAt: null, organization_users: { users: { id: id + 100, username: `u${id}`, profile: { firstName: 'ชื่อ', lastName: `${id}` } } }, ...extra });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.cohorts.findFirst.mockResolvedValue({ id: 4, examConfig: { examSetId: 3 } });
    prisma.enrollment.count.mockResolvedValue(7);
    prisma.quizAttempt.groupBy.mockResolvedValue([{ enrollmentId: 1, quizId: 3, _max: { score: '85.50' } }, { enrollmentId: 1, quizId: 6, _max: { score: '70' } }]);
});

test('pending / rejected / cancelled are reported as such, not "not_started"', async () => {
    prisma.enrollment.findMany.mockResolvedValue([
        row(1, 'pending'), row(2, 'rejected'), row(3, 'cancelled'), row(4, 'enrolled'),
        row(5, 'enrolled', { startedAt: new Date() }), row(6, 'dropped'), row(7, 'completed'),
    ]);
    const body = await (await get()).json();
    expect(body.learners.map((l) => l.status)).toEqual(['pending', 'rejected', 'cancelled', 'not_started', 'learning', 'failed', 'completed']);
    expect(body.total).toBe(7);
});

test('best submitted scores for the round exam set and the course pre/post-tests', async () => {
    prisma.enrollment.findMany.mockResolvedValue([row(1, 'completed'), row(2, 'enrolled')]);
    const body = await (await get()).json();
    expect(body.learners[0].scores).toEqual({ exam: 85.5, preTest: null, postTest: 70 });
    expect(body.learners[1].scores).toEqual({ exam: null, preTest: null, postTest: null });
    expect(prisma.quizAttempt.groupBy.mock.calls[0][0].where).toEqual(expect.objectContaining({ submittedAt: { not: null }, quizId: { in: [3, 5, 6] } }));
});

test('status and q filters reach the query (wildcards literal) with paging', async () => {
    prisma.enrollment.findMany.mockResolvedValue([]);
    await get('?status=pending&q=50%25_x&page=2&pageSize=10');
    const call = prisma.enrollment.findMany.mock.calls[0][0];
    expect(call.where.AND).toEqual(expect.arrayContaining([{ cohort_id: 4 }, { status: 'pending' }]));
    expect(JSON.stringify(call.where)).toContain('50\\\\%\\\\_x');
    expect(call.skip).toBe(10);
    expect(call.take).toBe(10);
    expect(JSON.stringify(call.select)).not.toMatch(/password|email|token/i);
});

test.each(['?status=bogus', `?q=${'x'.repeat(101)}`])('invalid filter %s → 400 INVALID_QUERY', async (query) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_QUERY');
});
