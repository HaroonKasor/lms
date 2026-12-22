/** @jest-environment node */
// QA round 4 R4-10: deleting a course follows the round rule. Only cancelled
// enrolments may remain; they are deleted in the same transaction and archived
// in the audit entry.
jest.mock('@/lib/course-authoring/route-utils', () => ({
    authoringRequest: jest.fn(async () => ({ organizationId: 1, session: { uid: 1, role: 'admin', isAdmin: true } })),
    managedCourse: jest.fn(async () => ({ id: 31n })),
    mapAuthoringCourse: jest.fn(), replaceCourseRelations: jest.fn(), validateCourseBasics: jest.fn(), validateCourseBinding: jest.fn(), validateExamSetReferences: jest.fn(),
    respondAuthoringError: jest.fn((error) => new Response(JSON.stringify({ error: { code: error.code || 'INTERNAL_ERROR', message: error.message } }), { status: { COURSE_HAS_ENROLMENTS: 409, COURSE_HAS_RESPONSES: 409 }[error.code] || 500 })),
}));
jest.mock('@/lib/course-authoring/rules', () => ({ authoringError: (code, message) => Object.assign(new Error(message), { code }) }));
jest.mock('@/lib/course-authoring/service', () => ({
    prepareCourseData: jest.fn(),
    assertNoEnrollments: jest.fn((count) => { if (Number(count) > 0) throw Object.assign(new Error('Courses with enrolments cannot be deleted.'), { code: 'COURSE_HAS_ENROLMENTS' }); }),
}));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { enrollment: { count: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() }, questionnaireResponse: { count: jest.fn() }, course: { delete: jest.fn() }, $transaction: jest.fn() } }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { DELETE } from './route';

const remove = () => DELETE(new Request('http://localhost/api/admin/courses/31', { method: 'DELETE' }), { params: Promise.resolve({ id: '31' }) });
const blocking = { courseId: 31n, OR: [{ status: { not: 'cancelled' } }, { certificates: { isNot: null } }] };

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
    prisma.enrollment.count.mockResolvedValue(0);
    prisma.questionnaireResponse.count.mockResolvedValue(0);
    prisma.enrollment.findMany.mockResolvedValue([]);
});

test('an active (or any non-cancelled) enrolment blocks the delete with 409', async () => {
    prisma.enrollment.count.mockResolvedValueOnce(1);
    const response = await remove();
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'COURSE_HAS_ENROLMENTS' } });
    expect(prisma.enrollment.count).toHaveBeenCalledWith({ where: blocking });
    expect(prisma.course.delete).not.toHaveBeenCalled();
    expect(prisma.enrollment.deleteMany).not.toHaveBeenCalled();
});

test('questionnaire answers block the delete with 409 COURSE_HAS_RESPONSES', async () => {
    prisma.questionnaireResponse.count.mockResolvedValueOnce(2);
    const response = await remove();
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'COURSE_HAS_RESPONSES' } });
    expect(prisma.course.delete).not.toHaveBeenCalled();
});

test('cancelled-only enrolments are deleted with the course and archived in the audit', async () => {
    prisma.enrollment.findMany.mockResolvedValueOnce([{ id: 9n, userId: 77n, cohort_id: 5n, enrolledAt: new Date('2026-11-01T00:00:00Z'), statusReason: null }]);
    const response = await remove();
    expect(response.status).toBe(200);
    expect(prisma.enrollment.count).toHaveBeenCalledTimes(2); // re-checked inside the transaction
    expect(prisma.enrollment.deleteMany).toHaveBeenCalledWith({ where: { courseId: 31n, status: 'cancelled' } });
    expect(prisma.course.delete).toHaveBeenCalledWith({ where: { id: 31n } });
    expect(prisma.enrollment.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(prisma.course.delete.mock.invocationCallOrder[0]);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({
        action: 'DELETE', entity: 'COURSE', entityId: 31n,
        details: { cancelledEnrolmentsDeleted: 1, cancelledEnrolments: [{ id: 9, userId: 77, roundId: 5, enrolledAt: new Date('2026-11-01T00:00:00Z'), statusReason: null }] },
    }));
});

test('an enrolment that appears between the check and the transaction still blocks', async () => {
    prisma.enrollment.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    const response = await remove();
    expect(response.status).toBe(409);
    expect(prisma.course.delete).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('a course with no enrolments deletes and audits zero archived rows', async () => {
    expect((await remove()).status).toBe(200);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ details: { cancelledEnrolmentsDeleted: 0, cancelledEnrolments: [] } }));
});
