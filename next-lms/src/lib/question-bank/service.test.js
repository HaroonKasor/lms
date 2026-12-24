/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        questionBank: { findFirst: jest.fn() },
        bankQuestion: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
        quizAttemptQuestion: { groupBy: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    },
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/course-authoring/service', () => ({ canManageCourse: jest.fn() }));
jest.mock('./db-json', () => ({ dbJson: jest.fn() }));

import prisma from '@/lib/prisma';
import { getQuestion, listQuestions } from './service';

const ctx = { session: { isAdmin: true }, organizationId: 8 };
const bankId = 5;
const used = { id: 12n, bankId, stem: 'Used question', points: 1, usageCount: 99 };
const unused = { id: 11n, bankId, stem: 'Unused question', points: 1, usageCount: 99 };

beforeEach(() => {
    jest.resetAllMocks();
    prisma.questionBank.findFirst.mockResolvedValue({ id: bankId });
});

test('list uses one grouped snapshot count for the ids on the requested page', async () => {
    prisma.bankQuestion.findMany.mockResolvedValue([used, unused]);
    prisma.bankQuestion.count.mockResolvedValue(6);
    prisma.quizAttemptQuestion.groupBy.mockResolvedValue([{ bankQuestionId: used.id, _count: { _all: 3 } }]);

    const result = await listQuestions(ctx, bankId, { page: 2, pageSize: 2 });

    expect(prisma.bankQuestion.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 2, take: 2 }));
    expect(prisma.bankQuestion.findMany.mock.calls[0][0].select).not.toHaveProperty('usageCount');
    expect(prisma.quizAttemptQuestion.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.quizAttemptQuestion.groupBy).toHaveBeenCalledWith({
        by: ['bankQuestionId'],
        where: { bankQuestionId: { in: [used.id, unused.id] } },
        _count: { _all: true },
    });
    expect(result).toMatchObject({ page: 2, pageSize: 2, total: 6, items: [
        { id: 12, usageCount: 3 },
        { id: 11, usageCount: 0 },
    ] });
});

test('an empty page skips the snapshot count', async () => {
    prisma.bankQuestion.findMany.mockResolvedValue([]);
    prisma.bankQuestion.count.mockResolvedValue(0);

    const result = await listQuestions(ctx, bankId, { page: 1, pageSize: 20 });

    expect(result.items).toEqual([]);
    expect(prisma.quizAttemptQuestion.groupBy).not.toHaveBeenCalled();
});

test.each([
    ['used', used, 3, [{ isCorrect: true }, { isCorrect: false }], { attempts: 2, correctRate: 0.5 }],
    ['unused', unused, 0, [], { attempts: 0, correctRate: null }],
])('detail counts all snapshots separately from submitted-attempt stats (%s)', async (_label, question, count, rows, stats) => {
    prisma.bankQuestion.findFirst.mockResolvedValue(question);
    prisma.quizAttemptQuestion.count.mockResolvedValue(count);
    prisma.quizAttemptQuestion.findMany.mockResolvedValue(rows);

    const result = await getQuestion(ctx, question.id);

    expect(prisma.bankQuestion.findFirst.mock.calls[0][0].select).not.toHaveProperty('usageCount');
    expect(prisma.quizAttemptQuestion.count).toHaveBeenCalledTimes(1);
    expect(prisma.quizAttemptQuestion.count).toHaveBeenCalledWith({ where: { bankQuestionId: question.id } });
    expect(result.question.usageCount).toBe(count);
    expect(result.stats).toEqual(stats);
});
