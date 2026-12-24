/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    courseInstructor: { findMany: jest.fn() },
    departmentGroupMetadata: { findFirst: jest.fn() },
    enrollment: { findMany: jest.fn(), count: jest.fn(async () => 0) },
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

    test.each(['9007199254740992', '9'.repeat(310)])('rejects an unsafe numeric report ID (%s)', async (id) => {
        const { error } = reportQuery(new Request(`http://localhost/api/admin/reports/learner-status?courseId=${id}`), 'learner-status');
        expect(error?.status).toBe(400);
        expect(await error.json()).toEqual({ error: { code: 'INVALID_REPORT_QUERY', message: 'ตัวกรองรายงานไม่ถูกต้อง' } });
    });

    test('accepts the largest safe numeric report ID', () => {
        const result = reportQuery(new Request('http://localhost/api/admin/reports/learner-status?courseId=9007199254740991'), 'learner-status');
        expect(result.filters.courseId).toBe(Number.MAX_SAFE_INTEGER);
    });

    test('writes a header row when there are no data rows', () => {
        expect(csv([], ['courseId', 'courseTitle'])).toBe('\uFEFF"courseId","courseTitle"\r\n');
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
        courses: { title: `Course ${id}`, _count: { sections: 2 } },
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
describe('explicit course filters intersect instructor scope', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        ensureDefaultOrganization.mockResolvedValue(1);
        prisma.courseInstructor.findMany.mockResolvedValue([{ courseId: 7 }]);
        for (const model of ['enrollment', 'quizAttempt', 'certificate', 'xapiStatement']) {
            prisma[model].findMany.mockResolvedValue([]);
            prisma[model].count?.mockResolvedValue(0);
        }
    });

    test.each([
        ['learner-status', 'enrollment', (where) => where.courses],
        ['examination-score', 'quizAttempt', (where) => where.enrollments.courses],
        ['attempt-history', 'quizAttempt', (where) => where.enrollments.courses],
        ['certificates', 'certificate', (where) => where.OR[0].enrollment.is.courses],
        ['lrs', 'xapiStatement', (where) => where.enrollment.courses],
    ])('%s applies the course restriction in both report and export', async (name, model, courseWhere) => {
        const instructor = { uid: 9, role: 'instructor', isAdmin: false };
        for (const exportAll of [false, true]) {
            for (const [requested, expected] of [[8, []], [7, [7]]]) {
                const query = reportQuery(new Request(`http://localhost/api/admin/reports/${name}?courseId=${requested}`), name);
                const report = await getReport(name, instructor, query, { exportAll });
                expect(report.total).toBe(0);
                expect(courseWhere(prisma[model].findMany.mock.calls.at(-1)[0].where)).toEqual({ organization_id: 1, id: { in: expected } });
                if (!exportAll) expect(courseWhere(prisma[model].count.mock.calls.at(-1)[0].where)).toEqual({ organization_id: 1, id: { in: expected } });
            }
        }
    });
});

test('an explicit course cannot widen an instructor with no managed courses, and admin filters still work', async () => {
    prisma.courseInstructor.findMany.mockResolvedValueOnce([]);
    prisma.enrollment.findMany.mockResolvedValue([]);
    const query = reportQuery(new Request('http://localhost/api/admin/reports/learner-status?courseId=7'), 'learner-status');
    await getReport('learner-status', { uid: 9, role: 'instructor', isAdmin: false }, query);
    expect(prisma.enrollment.findMany.mock.calls.at(-1)[0].where.courses).toEqual({ organization_id: 1, id: { in: [] } });
    await getReport('learner-status', { uid: 1, isAdmin: true }, query);
    expect(prisma.enrollment.findMany.mock.calls.at(-1)[0].where.courses).toEqual({ organization_id: 1, id: 7 });
});

describe('bounded report export', () => {
    const admin = { uid: 1, isAdmin: true };
    const attempt = (id) => ({
        id, attemptNo: 1, score: 100, passed: true, questions: [],
        quizzes: { id: 1, title: id > 500 ? 'needle' : 'other', courseId: 7 },
        enrollments: { userId: 101 },
    });
    const record = {
        enrollment: (id) => ({
            id, userId: 101, courseId: 7, status: 'in_progress', progressPercent: 20,
            courses: { title: 'Needle', _count: { sections: 1 } },
            organization_users: { users: { username: 'learner' } }, learning_progress: [],
        }),
        quizAttempt: (id) => ({ ...attempt(id), quizzes: { id: 1, title: 'Needle', courseId: 7 } }),
        certificate: (id) => ({ id, status: 'issued', recipientName: 'Needle', enrollment: null, learningPathId: 90, learningPath: { title: 'Path' } }),
        xapiStatement: (id) => ({ id, statementId: 'Needle', verbId: 'completed', enrollment: { courseId: 7 } }),
    };
    const setup = (model, size, fixture) => {
        const db = prisma[model];
        db.findMany.mockClear().mockImplementation(async ({ take, cursor }) =>
            Array.from({ length: Math.min(take, size - (cursor?.id ?? 0)) }, (_, index) => fixture((cursor?.id ?? 0) + index + 1)));
        return db;
    };
    const run = (name, exportAll, params = 'page=2&pageSize=1&q=needle') => getReport(
        name, admin, reportQuery(new Request('http://localhost/report?' + params), name), { exportAll },
    );

    test.each([
        ['learner-status', 'enrollment'], ['examination-score', 'quizAttempt'],
        ['attempt-history', 'quizAttempt'], ['certificates', 'certificate'], ['lrs', 'xapiStatement'],
    ])('%s exports every search match independently of the requested page', async (name, model) => {
        const db = setup(model, 502, record[model]);
        const result = await run(name, true);
        expect(result.total).toBe(502);
        expect(result.items).toHaveLength(502);
        expect(db.findMany).toHaveBeenCalledTimes(2);
        expect(db.findMany.mock.calls[0][0]).toMatchObject({ take: 500, orderBy: [expect.any(Object), { id: 'asc' }] });
        expect(db.findMany.mock.calls[1][0]).toMatchObject({ take: 500, cursor: { id: 500 }, skip: 1 });
    });

    test('applies search before slicing pages and counts matches beyond the first batch', async () => {
        setup('quizAttempt', 504, attempt);
        const result = await run('examination-score', false);
        expect(result.total).toBe(4);
        expect(result.items).toMatchObject([{ attemptId: 502 }]);
    });

    test.each([50000, 50001])('learner-status returns %i rows to enforce the export boundary', async (size) => {
        const db = setup('enrollment', size + (size === 50001 ? 1000 : 0), record.enrollment);
        const result = await run('learner-status', true, 'status=learning&q=needle&pageSize=1');
        expect(result.items).toHaveLength(size);
        expect(db.findMany).toHaveBeenCalledTimes(101);
        expect(db.findMany.mock.calls.every(([args]) => args.take === 500)).toBe(true);
    });
});

test('database failures become a generic coded report error', async () => {
    const error = Object.assign(new Error('database failure'), { code: 'P2024' });
    prisma.enrollment.findMany.mockRejectedValueOnce(error);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        await expect(getReport('learner-status', { isAdmin: true }, reportQuery(new Request('http://local/'), 'learner-status'), { exportAll: true }))
            .rejects.toMatchObject({ code: 'REPORT_FAILED', message: 'Report query failed' });
        expect(log).toHaveBeenCalledWith('[reports] query failed', { name: 'Error', code: 'P2024' });
    } finally {
        log.mockRestore();
    }
});
