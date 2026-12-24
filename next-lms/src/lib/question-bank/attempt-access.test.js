/** @jest-environment node */
// Security review M5: starting a quiz attempt uses the player's access rule.
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: null } }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn() }));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        quiz: { findFirst: jest.fn(async () => ({ id: 5, courseId: 50, status: 'published', course: { id: 50, organization_id: 1 }, drawRules: [], fixedQuestions: [] })) },
        enrollment: { findFirst: jest.fn(), findUnique: jest.fn() },
        quizAttempt: { findFirst: jest.fn() },
        $transaction: jest.fn(),
    },
}));

import prisma from '@/lib/prisma';
import { startAttempt, submitAttempt } from './attempts';

beforeEach(() => jest.clearAllMocks());

test.each([
    ['PENDING_APPROVAL', { status: 'pending' }],
    ['LEARN_WINDOW_EXPIRED', { learningEndAt: new Date(0) }],
    ['LEARN_WINDOW_NOT_STARTED', { learningStartAt: new Date('2100-01-01') }],
    ['NOT_ACTIVE', { status: 'suspended' }],
])('%s refuses to start an attempt and writes nothing', async (code, fields) => {
    prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 1, courseId: 50, status: 'in_progress', ...fields });
    await expect(startAttempt({ uid: 7 }, 5)).rejects.toMatchObject({ code, status: 403, isQuestionBankError: true });
    expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: 7, courseId: 50, organization_id: 1 },
    }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
});

test('no enrolment keeps the existing ENROLLMENT_REQUIRED code', async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce(null);
    await expect(startAttempt({ uid: 7 }, 5)).rejects.toMatchObject({ code: 'ENROLLMENT_REQUIRED' });
});

test('failed grading rolls back the final answers in the same transaction', async () => {
    const enrollment = { id: 1, userId: 7, courseId: 50, status: 'in_progress' };
    const question = { id: 10, seq: 1, type: 'single_choice', options: [{ id: 'a' }], answerKey: { correct: ['a'] }, points: 1, response: null };
    const attempt = { id: 9, quizId: 5, enrollmentId: 1, enrollments: enrollment, questions: [question], submittedAt: null };
    const failure = new Error('fixture grade write failed');
    prisma.enrollment.findFirst.mockResolvedValueOnce(enrollment);
    prisma.enrollment.findUnique.mockResolvedValueOnce(null);
    prisma.quizAttempt.findFirst.mockResolvedValue(attempt);
    prisma.$transaction.mockImplementation(async (work) => {
        const staged = structuredClone(question);
        const tx = {
            $queryRaw: async () => [enrollment],
            enrollment: { findUnique: async () => enrollment },
            quizAttempt: {
                count: async () => 1,
                findFirst: async () => ({ ...attempt, questions: [staged] }),
                updateMany: async () => ({ count: 1 }),
            },
            $executeRaw: async (query, payload) => {
                if (!query.join('').includes('answered_at')) throw failure;
                staged.response = JSON.parse(payload)[0].response;
            },
        };
        const result = await work(tx);
        question.response = staged.response;
        return result;
    });

    await expect(submitAttempt({ uid: 7 }, 9, [{ questionId: 10, response: { optionId: 'a' } }])).rejects.toBe(failure);
    expect(question.response).toBeNull();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
});
