/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    courseInstructor: { findMany: jest.fn() }, enrollment: { count: jest.fn(), findMany: jest.fn() },
    certificate: { count: jest.fn() }, quizAttempt: { findMany: jest.fn() }, learningTimeDaily: { findMany: jest.fn() },
} }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { GET } from './route';

const admin = { uid: 1, isAdmin: true };
const instructor = { uid: 2, isAdmin: false };
const rangeRows = {
    7: { enrolments: 2, completions: 1, certificates: 1, seconds: 420 },
    30: { enrolments: 5, completions: 3, certificates: 2, seconds: 1800 },
    90: { enrolments: 9, completions: 6, certificates: 4, seconds: 5400 },
};
const daysFor = (date) => Math.floor((Date.now() - new Date(date).getTime()) / 86400000) + 1;

describe('admin dashboard fixtures', () => {
    beforeEach(() => {
        jest.useFakeTimers({ now: new Date('2026-04-10T12:00:00Z').getTime() });
        jest.clearAllMocks();
        requireSession.mockResolvedValue({ session: admin, response: null });
        ensureDefaultOrganization.mockResolvedValue(1);
        prisma.courseInstructor.findMany.mockResolvedValue([{ courseId: 7 }]);
        prisma.enrollment.count.mockImplementation(({ where }) => {
            if (!where.enrolledAt && !where.completedAt) return 11;
            const days = daysFor(where.enrolledAt?.gte || where.completedAt?.gte);
            return where.enrolledAt ? rangeRows[days].enrolments : rangeRows[days].completions;
        });
        prisma.certificate.count.mockImplementation(({ where }) => rangeRows[daysFor(where.issuedAt.gte)]?.certificates || 0);
        prisma.quizAttempt.findMany.mockResolvedValue([{ score: 80, enrollmentId: 1 }]);
        prisma.enrollment.findMany.mockResolvedValue([{ id: 1, userId: 20, courseId: 7, enrolledAt: new Date('2026-04-06T00:00:00Z'), completedAt: new Date('2026-04-08T00:00:00Z'), courses: { title: 'Scoped course' } }]);
        prisma.learningTimeDaily.findMany.mockImplementation(({ where }) => {
            const row = rangeRows[daysFor(where.day.gte)];
            return row ? [{ userId: 20, day: where.day.gte, seconds: row.seconds }] : [];
        });
    });

    afterEach(() => jest.useRealTimers());

    test.each([7, 30, 90])('returns fixture KPIs for the %id range', async (days) => {
        const response = await GET(new Request(`http://localhost/api/admin/dashboard?range=${days}d`));
        const body = await response.json();
        expect(body.kpis).toMatchObject({ activeLearners: 11, enrolments: rangeRows[days].enrolments, completions: rangeRows[days].completions, certificates: rangeRows[days].certificates, learningMinutes: rangeRows[days].seconds / 60 });
    });

    test('rejects an invalid range and applies instructor course scope', async () => {
        expect((await GET(new Request('http://localhost/api/admin/dashboard?range=14d'))).status).toBe(400);
        requireSession.mockResolvedValue({ session: instructor, response: null });
        await GET(new Request('http://localhost/api/admin/dashboard?range=7d'));
        expect(prisma.enrollment.count.mock.calls[0][0].where.courses.id).toEqual({ in: [7] });
    });

    test('includes previous KPI values, a scoped pending queue, and declares score percent', async () => {
        const body = await (await GET(new Request('http://localhost/api/admin/dashboard?range=7d'))).json();
        expect(body).toMatchObject({ previousKpis: expect.any(Object), averageScoreUnit: 'percent' });
        expect(body.pendingApprovals).toHaveLength(1);
    });
});
