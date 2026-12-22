/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { cohorts: { findFirst: jest.fn() }, enrollment: { findFirst: jest.fn() } },
}));

jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/course-authoring/service', () => ({ ...jest.requireActual('@/lib/course-authoring/service'), resetRoundExamResult: jest.fn() }));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    authoringRequest: jest.fn(),
    managedCourse: jest.fn(),
    respondAuthoringError: jest.requireActual('@/lib/course-authoring/route-utils').respondAuthoringError,
}));

import { POST } from './route';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { authoringError } from '@/lib/course-authoring/rules';
import { resetRoundExamResult } from '@/lib/course-authoring/service';
import { authoringRequest, managedCourse } from '@/lib/course-authoring/route-utils';

const COURSE = { id: 2, authoringType: 'EXAM', preTestConfig: { examSetId: 5 }, postTestConfig: null };
const ROUND = { id: 4, examConfig: { examSetId: 3 } };
const call = (body, { id = '2', roundId = '4' } = {}) => {
    authoringRequest.mockResolvedValue({ organizationId: 1, session: { uid: 9, isAdmin: false, role: 'instructor' }, body: { confirm: true, ...body } });
    return POST(new Request('http://localhost'), { params: Promise.resolve({ id, roundId }) });
};

beforeEach(() => {
    jest.clearAllMocks();
    managedCourse.mockResolvedValue(COURSE);
    prisma.cohorts.findFirst.mockResolvedValue(ROUND);
    prisma.enrollment.findFirst.mockResolvedValue({ id: 8, userId: 70 });
    resetRoundExamResult.mockResolvedValue({ count: 1 });
});

describe('result reset route', () => {
    test('result reset is audit-logged with the learner, round and exam set', async () => {
        const response = await call({ enrollmentId: 8, examSetId: 3 });
        expect(response.status).toBe(200);
        expect(resetRoundExamResult).toHaveBeenCalledWith(prisma, 8, 3);
        expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({
            action: 'RESET',
            entity: 'EXAM_RESULT',
            entityId: 8,
            details: expect.objectContaining({ courseId: 2, roundId: 4, examSetId: 3, learnerId: 70, attemptsDeleted: 1 }),
        }));
    });

    test('the enrolment lookup is scoped to this round, course and organization', async () => {
        await call({ enrollmentId: 8, examSetId: 3 });
        expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 8, courseId: 2, cohort_id: 4, organization_id: 1 },
        }));
    });

    test('4c HIGH: an enrolment from another round/course/organization is 404 and nothing is deleted', async () => {
        prisma.enrollment.findFirst.mockResolvedValue(null);
        const response = await call({ enrollmentId: 999, examSetId: 3 });
        expect(response.status).toBe(404);
        expect((await response.json()).error.code).toBe('ENROLLMENT_NOT_FOUND');
        expect(resetRoundExamResult).not.toHaveBeenCalled();
        expect(writeAdminAudit).not.toHaveBeenCalled();
    });

    test('4c HIGH: an exam set not configured on this round or course is 404', async () => {
        const response = await call({ enrollmentId: 8, examSetId: 77 });
        expect(response.status).toBe(404);
        expect((await response.json()).error.code).toBe('EXAM_SET_NOT_FOUND');
        expect(resetRoundExamResult).not.toHaveBeenCalled();
    });

    test("the course's pre-test exam set is accepted; the round's is the default", async () => {
        expect((await call({ enrollmentId: 8, examSetId: 5 })).status).toBe(200);
        expect(resetRoundExamResult).toHaveBeenLastCalledWith(prisma, 8, 5);
        expect((await call({ enrollmentId: 8 })).status).toBe(200);
        expect(resetRoundExamResult).toHaveBeenLastCalledWith(prisma, 8, 3);
    });

    test("4c HIGH: an instructor on another instructor's course is 403 before any lookup", async () => {
        managedCourse.mockRejectedValue(authoringError('COURSE_FORBIDDEN', 'You may only manage courses you created.'));
        const response = await call({ enrollmentId: 8, examSetId: 3 });
        expect(response.status).toBe(403);
        expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
        expect(resetRoundExamResult).not.toHaveBeenCalled();
    });

    test.each([
        [{ enrollmentId: '8', examSetId: 3 }, 400],
        [{ enrollmentId: 8, examSetId: '3' }, 400],
        [{ enrollmentId: 0, examSetId: 3 }, 400],
    ])('strict ids %j → %s', async (body, status) => {
        expect((await call(body)).status).toBe(status);
        expect(resetRoundExamResult).not.toHaveBeenCalled();
    });

    test.each([['abc', '4'], ['2', 'x']])('non-numeric course/round ids (%s, %s) → 404', async (id, roundId) => {
        expect((await call({ enrollmentId: 8, examSetId: 3 }, { id, roundId })).status).toBe(404);
    });
});
