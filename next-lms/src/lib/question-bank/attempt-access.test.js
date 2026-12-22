/** @jest-environment node */
// Security review M5: starting a quiz attempt uses the player's access rule.
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: null } }));
jest.mock('@/lib/server/quiz-completion', () => ({ applyQuizResult: jest.fn() }));
jest.mock('@/lib/learning/section-progress', () => ({ findSectionEnrollment: jest.fn() }));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        quiz: { findFirst: jest.fn(async () => ({ id: 5, courseId: 50, status: 'published', course: { id: 50, organization_id: 1 }, drawRules: [], fixedQuestions: [] })) },
        enrollment: { findFirst: jest.fn() },
        quizAttempt: { create: jest.fn() },
    },
}));

import prisma from '@/lib/prisma';
import { findSectionEnrollment } from '@/lib/learning/section-progress';
import { startAttempt } from './attempts';

beforeEach(() => jest.clearAllMocks());

test.each([
    ['PENDING_APPROVAL', 403],
    ['LEARN_WINDOW_EXPIRED', 403],
    ['LEARN_WINDOW_NOT_STARTED', 403],
    ['NOT_ACTIVE', 403],
])('%s refuses to start an attempt and writes nothing', async (reason, status) => {
    findSectionEnrollment.mockResolvedValueOnce({ allowed: false, reason, enrollment: null });
    await expect(startAttempt({ uid: 7 }, 5)).rejects.toMatchObject({ code: reason, status, isQuestionBankError: true });
    expect(findSectionEnrollment).toHaveBeenCalledWith({ userId: 7, courseId: 50 });
    expect(prisma.quizAttempt.create).not.toHaveBeenCalled();
});

test('no enrolment keeps the existing ENROLLMENT_REQUIRED code', async () => {
    findSectionEnrollment.mockResolvedValueOnce({ allowed: false, reason: 'NOT_ENROLLED', enrollment: null });
    await expect(startAttempt({ uid: 7 }, 5)).rejects.toMatchObject({ code: 'ENROLLMENT_REQUIRED' });
});
