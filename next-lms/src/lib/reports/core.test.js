/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    courseInstructor: { findMany: jest.fn() },
    departmentGroupMetadata: { findFirst: jest.fn() },
    enrollment: { findMany: jest.fn() },
    quizAttempt: { count: jest.fn(), findMany: jest.fn() },
    certificate: { count: jest.fn(), findMany: jest.fn() },
    xapiStatement: { count: jest.fn(), findMany: jest.fn() },
} }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));

import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { csv, exportAllowed, getReport, MAX_EXPORT, reportQuery } from '@/lib/reports/core';

describe('report query and CSV safeguards', () => {
    test('validates pagination, known filter values, and sort syntax', () => {
        const valid = reportQuery(new Request('http://localhost/api/admin/reports/learner-status?page=2&pageSize=30&courseId=4&sort=enrolledAt:asc'));
        expect(valid).toMatchObject({ page: 2, pageSize: 30, filters: { courseId: 4, sort: { field: 'enrolledAt', direction: 'asc' } } });
        expect(reportQuery(new Request('http://localhost/api/admin/reports/learner-status?page=0')).error.status).toBe(400);
        expect(reportQuery(new Request('http://localhost/api/admin/reports/learner-status?sort=drop%20table')).error.status).toBe(400);
    });

    test.each([
        ['learner-status', 'enrolledAt'], ['examination-score', 'score'], ['attempt-history', 'submittedAt'], ['certificates', 'issuedAt'], ['lrs', 'receivedAt'],
    ])('%s accepts its allowed sort and rejects another report sort', (name, field) => {
        expect(reportQuery(new Request(`http://localhost/api/admin/reports/${name}?sort=${field}:asc`), name).error).toBeUndefined();
        expect(reportQuery(new Request(`http://localhost/api/admin/reports/${name}?sort=unknown:asc`), name).error.status).toBe(400);
    });

    test('writes a BOM and makes spreadsheet formulas inert', () => {
        const output = csv([{ learnerName: '=HYPERLINK("https://bad.example")', score: 80, plus: '+x', minus: '-x', at: '@x', tab: '\tvalue', cr: '\rvalue' }]);
        expect(output.charCodeAt(0)).toBe(0xFEFF);
        expect(output).toContain("'=HYPERLINK");
        expect(output).toContain("'+x");
        expect(output).toContain("'-x");
        expect(output).toContain("'@x");
        // Tabs/CR are removed by text() before the cell is written; the
        // written value is plain "value", not a formula prefix.
        expect(output).toContain('"value"');
    });

    test('checks the trimmed value that is actually written to CSV', () => {
        expect(csv([{ value: '  =SUM(1+1)' }])).toContain("'=SUM(1+1)");
    });

    test('keeps the documented export cap', () => {
        expect(MAX_EXPORT).toBe(50000);
    });

    test('rate limits the seventh export in a minute', () => {
        const actor = `test-${Date.now()}`;
        for (let i = 0; i < 6; i += 1) expect(exportAllowed(actor)).toBe(true);
        expect(exportAllowed(actor)).toBe(false);
    });
});

describe('report fixtures, filters and instructor scope', () => {
    const admin = { uid: 1, isAdmin: true, organizationId: 1 };
    const instructor = { uid: 9, isAdmin: false, organizationId: 1 };
    const query = (name, suffix = '') => reportQuery(new Request(`http://localhost/api/admin/reports/${name}?${suffix}`), name);
    const enrollment = (id, state, progress = 0) => ({
        id, userId: id + 100, courseId: id < 3 ? 7 : 8, status: state, progressPercent: progress,
        startedAt: null, completedAt: null, enrolledAt: new Date('2026-01-02T00:00:00Z'),
        courses: { title: `Course ${id}`, sections: [{ id: 1 }, { id: 2 }] },
        organization_users: { users: { username: `learner${id}`, email: `learner${id}@example.test`, profile: { firstName: 'Learner', lastName: String(id) } } },
        learning_progress: id === 1 ? [{ completion: true, progressPercent: 50 }] : [],
    });

    beforeEach(() => {
        jest.clearAllMocks();
        ensureDefaultOrganization.mockResolvedValue(1);
        prisma.courseInstructor.findMany.mockResolvedValue([{ courseId: 7 }]);
        prisma.departmentGroupMetadata.findFirst.mockResolvedValue(null);
    });

    test('reports media completion, rejected and suspended enrolments, paging, totals, and the groups-table filter', async () => {
        prisma.enrollment.findMany.mockResolvedValue([enrollment(1, 'in_progress'), enrollment(2, 'rejected'), enrollment(3, 'suspended')]);
        prisma.departmentGroupMetadata.findFirst.mockResolvedValue({ department: { department_users: [{ user_id: 101 }] } });
        const report = await getReport('learner-status', admin, query('learner-status', 'groupId=55&pageSize=1&status=learning'));
        expect(report).toMatchObject({ total: 1, pageSize: 1, items: [{ learnerId: 101, progressPercent: 50, status: 'LEARNING' }] });
        expect(prisma.enrollment.findMany.mock.calls[0][0].where.userId).toEqual({ in: [101] });
        const statuses = (await getReport('learner-status', admin, query('learner-status'))).items.map((item) => item.status);
        expect(statuses).toEqual(expect.arrayContaining(['REJECTED', 'SUSPENDED']));
    });

    test.each([
        ['learner-status', 'courseId=7&roundId=2&groupId=3&sectionId=4&dateFrom=2026-01-01&dateTo=2026-01-31&status=learning&q=learner'],
        ['examination-score', 'courseId=7&groupId=3&quizId=4&userId=101&dateFrom=2026-01-01&dateTo=2026-01-31&status=passed&q=quiz'],
        ['attempt-history', 'courseId=7&groupId=3&quizId=4&userId=101&dateFrom=2026-01-01&dateTo=2026-01-31&status=failed&q=quiz'],
        ['certificates', 'courseId=7&groupId=3&pathId=4&dateFrom=2026-01-01&dateTo=2026-01-31&status=issued&q=certificate'],
        ['lrs', 'courseId=7&groupId=3&actorId=101&dateFrom=2026-01-01&dateTo=2026-01-31&status=completed&q=statement'],
    ])('%s parses every supported filter, caps page size, and rejects malformed filters', (name, filters) => {
        // QA round 3 N9: above the maximum is a 400, not a silent cap.
        expect(query(name, `${filters}&page=2&pageSize=999`).error.status).toBe(400);
        const parsed = query(name, `${filters}&page=2&pageSize=100`);
        expect(parsed.page).toBe(2);
        expect(parsed.pageSize).toBe(100);
        expect(query(name, filters.replace(/status=[^&]+/, 'status=bogus%20status')).error.status).toBe(400);
        expect(parsed.filters.courseId).toBe(7);
        expect(parsed.filters.groupId).toBe(3);
        expect(query(name, 'courseId=zero').error.status).toBe(400);
    });

    test('shows bank attempts with scores in examination-score and attempt-history and keeps matching totals', async () => {
        const bankAttempt = { id: 31, attemptNo: 2, score: 87, passed: true, startedAt: new Date(), submittedAt: new Date(), timedOut: false, questions: [{ id: 1, bankQuestionId: 44 }], quizzes: { id: 8, title: 'Bank quiz', courseId: 7 }, enrollments: { userId: 101 } };
        prisma.quizAttempt.count.mockResolvedValue(1);
        prisma.quizAttempt.findMany.mockResolvedValue([bankAttempt]);
        for (const name of ['examination-score', 'attempt-history']) {
            const report = await getReport(name, admin, query(name, 'status=passed'));
            expect(report).toMatchObject({ total: 1, items: [{ score: 87, bankQuestionCount: 1, passed: true }] });
        }
        expect(prisma.quizAttempt.count.mock.calls[0][0].where.passed).toBe(true);
    });

    test('shows held, revoked path and course certificates with their fixture statuses', async () => {
        prisma.certificate.count.mockResolvedValue(3);
        prisma.certificate.findMany.mockResolvedValue([
            { id: 1, status: 'issued', issuedAt: new Date(), verifyCode: 'course', recipientName: 'One', learningPathId: null, enrollment: { courseId: 7, courses: { title: 'Course 7' } }, learningPath: null },
            { id: 2, status: 'held', issuedAt: new Date(), verifyCode: 'path', recipientName: 'Two', learningPathId: 90, enrollment: null, learningPath: { title: 'Path 90' } },
            { id: 3, status: 'revoked', issuedAt: new Date(), verifyCode: 'revoked', recipientName: 'Three', learningPathId: null, enrollment: { courseId: 7, courses: { title: 'Course 7' } }, learningPath: null },
        ]);
        const report = await getReport('certificates', admin, query('certificates'));
        expect(report).toMatchObject({ total: 3 });
        expect(report.items).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'held', pathId: 90 }), expect.objectContaining({ status: 'revoked' })]));
    });

    test('limits instructors to their own courses while admins see the unscoped report', async () => {
        prisma.enrollment.findMany.mockResolvedValue([enrollment(1, 'enrolled')]);
        await getReport('learner-status', instructor, query('learner-status'));
        expect(prisma.enrollment.findMany.mock.calls[0][0].where.courses.id).toEqual({ in: [7] });
        await getReport('learner-status', admin, query('learner-status'));
        expect(prisma.enrollment.findMany.mock.calls[1][0].where.courses.id).toBeUndefined();
    });

    test('omits learner email from exports unless an admin explicitly opts in', async () => {
        prisma.enrollment.findMany.mockResolvedValue([enrollment(1, 'enrolled')]);
        const adminDefault = await getReport('learner-status', admin, query('learner-status'), { exportAll: true });
        const adminWithEmail = await getReport('learner-status', admin, query('learner-status', 'includeEmail=1'), { exportAll: true });
        const instructorWithEmail = await getReport('learner-status', instructor, query('learner-status', 'includeEmail=1'), { exportAll: true });
        expect(adminDefault.items[0].learnerEmail).toBeUndefined();
        expect(adminWithEmail.items[0].learnerEmail).toBe('learner1@example.test');
        expect(instructorWithEmail.items[0].learnerEmail).toBeUndefined();
    });
});
