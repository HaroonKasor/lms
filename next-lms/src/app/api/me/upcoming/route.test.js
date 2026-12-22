/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { enrollment: { findMany: jest.fn() }, quizAttempt: { groupBy: jest.fn() } },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { GET } from './route';

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7 }, response: null });
    ensureDefaultOrganization.mockResolvedValue(1);
    prisma.enrollment.findMany.mockResolvedValue([{
        id: 31n,
        courseId: 55n,
        learningEndAt: new Date('2026-12-01T00:00:00Z'),
        cohorts: { examConfig: { examSetId: 9, attempts: 3 } },
        courses: {
            title: 'คอร์สสอบ', authoringType: 'EXAM',
            quizzes: [
                { id: 9n, title: 'แบบทดสอบปลายคอร์ส', maxAttempts: 1, passingScore: 60, timeLimitMin: null, shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score' },
                { id: 10n, title: 'ผ่านแล้ว', maxAttempts: 2, passingScore: 60, timeLimitMin: null, shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score' },
            ],
        },
    }]);
    prisma.quizAttempt.groupBy
        .mockResolvedValueOnce([{ enrollmentId: 31n, quizId: 9n, _count: { _all: 1 } }, { enrollmentId: 31n, quizId: 10n, _count: { _all: 1 } }])
        .mockResolvedValueOnce([{ enrollmentId: 31n, quizId: 10n, _count: { _all: 1 } }]);
});

test('lists only the caller’s unpublished-passed work with no question or answer data', async () => {
    const response = await GET(new Request('http://localhost/api/me/upcoming'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{
        kind: 'exam', courseId: 55, quizId: 9, title: 'แบบทดสอบปลายคอร์ส',
        dueAt: '2026-12-01T00:00:00.000Z', attemptsLeft: 2,
    }]);
    const query = prisma.enrollment.findMany.mock.calls[0][0];
    expect(query.where).toEqual(expect.objectContaining({ userId: 7, organization_id: 1, status: { in: ['enrolled', 'in_progress'] } }));
    expect(JSON.stringify(query.select)).not.toMatch(/questionText|choicesJson|answerKey|answersJson|email|password|profile/i);
    expect(prisma.quizAttempt.groupBy.mock.calls[0][0].where).toEqual({ enrollmentId: { in: [31n] }, quizId: { in: [9n, 10n] } });
});

test('requires a session', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await GET(new Request('http://localhost/api/me/upcoming'))).status).toBe(401);
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
});
