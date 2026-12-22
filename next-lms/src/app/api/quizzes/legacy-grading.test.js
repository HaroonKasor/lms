/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        quiz: { findUnique: jest.fn() },
        enrollment: { findFirst: jest.fn() },
        quizAttempt: { aggregate: jest.fn(), create: jest.fn(async ({ data }) => ({ id: 77, ...data })), findFirst: jest.fn(async () => null) },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/quiz-completion', () => ({ applyQuizResult: jest.fn(async () => ({ required: false, mode: null, status: 'NONE' })) }));

import prisma from '@/lib/prisma';
import { GET, POST } from './route';
import { legacyOptionId, normalizeLegacyChoices } from '@/lib/design-gaps/quiz';
import { legacyToBankShape, gradeQuestion, snapshotQuestion, createRng } from '@/lib/question-bank/engine';

const LETTER = { id: 1, questionText: 'รวมยอด', question_type: 'single_choice', choicesJson: [{ id: 'a', text: 'SUM' }, { id: 'b', text: 'COUNT' }, { id: 'c', text: 'ROUND' }], correct_answer_ids: ['a'] };
const NUMERIC = { id: 2, questionText: 'สองบวกสอง', question_type: 'single_choice', choicesJson: ['3', '4', '5'], correct_answer_ids: ['1'] };
const MULTI = { id: 3, questionText: 'ค้นหา', question_type: 'multiple_choice', choicesJson: [{ id: 'a', text: 'VLOOKUP' }, { id: 'b', text: 'SUM' }, { id: 'c', text: 'XLOOKUP' }], correct_answer_ids: ['a', 'c'] };

function quiz(questions, extra = {}) {
    return {
        id: 1, courseId: 50, sectionId: 1, title: 'Q', status: 'published', passingScore: '70', timeLimitMin: 10, maxAttempts: 2,
        shuffleQuestions: false, shuffleOptions: false, reviewMode: 'score',
        course: { id: 50, hasCertificate: false, certificateMode: null, title: 'C', organization_id: 1 },
        questions, quiz_attempts: [], drawRules: [], _count: { drawRules: 0, fixedQuestions: 0 }, ...extra,
    };
}
const submit = (answers, extra = {}) => POST(new Request('http://localhost/api/quizzes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quizId: 1, answers, ...extra }) }));

beforeEach(() => {
    jest.clearAllMocks();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress', completedAt: null, cohorts: null });
    prisma.quizAttempt.aggregate.mockResolvedValue({ _max: { attemptNo: null }, _count: { _all: 0 } });
});

describe('normaliser', () => {
    test('letter ids, index ids and index keys all resolve to option ids', () => {
        expect(normalizeLegacyChoices(LETTER.choicesJson, ['a']).correct).toEqual(['a']);
        expect(normalizeLegacyChoices(LETTER.choicesJson, ['0']).correct).toEqual(['a']);
        expect(normalizeLegacyChoices(NUMERIC.choicesJson, ['1'])).toEqual({ options: [{ id: '0', text: '3' }, { id: '1', text: '4' }, { id: '2', text: '5' }], correct: ['1'] });
        expect(legacyOptionId(normalizeLegacyChoices(LETTER.choicesJson).options, 2)).toBe('c');
        expect(legacyOptionId(normalizeLegacyChoices(LETTER.choicesJson).options, 'z')).toBeNull();
    });
});

describe('legacy POST /api/quizzes grading', () => {
    test.each([
        ['letter id, answered by index', LETTER, [0], 100],
        ['letter id, answered by id', LETTER, ['a'], 100],
        ['letter id, wrong', LETTER, [1], 0],
        ['numeric id, answered by index', NUMERIC, [1], 100],
        ['numeric id, wrong', NUMERIC, [0], 0],
        ['multiple choice, both right', MULTI, [['c', 'a']], 100],
        ['multiple choice, one missing', MULTI, [['a']], 0],
    ])('%s', async (_label, question, answers, score) => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([question]));
        const body = await (await submit(answers)).json();
        expect(body.attempt.score).toBe(score);
    });

    test('a client-sent startedAt is ignored: the server clock wins', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER]));
        const response = await submit([0], { startedAt: '2000-01-01T00:00:00Z' });
        expect(response.status).toBe(200);
        const data = prisma.quizAttempt.create.mock.calls[0][0].data;
        expect(Math.abs(new Date(data.startedAt).getTime() - Date.now())).toBeLessThan(5000);
        expect(data.timedOut).toBe(false);
        expect((await submit([0], { startedAt: 'not-a-date' })).status).toBe(200);
    });

    test('an EXAM round override sets the attempt limit and pass mark of the legacy submit', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER, NUMERIC]));
        prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress', completedAt: null, cohorts: { examConfig: { examSetId: 1, attempts: 1, passMark: 40 } } });
        const body = await (await submit([0, 0])).json();
        expect(body.attempt).toEqual(expect.objectContaining({ score: 50, passed: true, attemptsLeft: 0 }));
        prisma.quizAttempt.aggregate.mockResolvedValue({ _max: { attemptNo: 1 }, _count: { _all: 1 } });
        expect((await submit([0, 0])).status).toBe(409);
    });
});

describe('learner GET /api/quizzes?id=', () => {
    const get = () => GET(new Request('http://localhost/api/quizzes?id=1'));

    test('returns the effective limits and the open attempt', async () => {
        prisma.quiz.findUnique.mockResolvedValue({ ...quiz([LETTER], { maxAttempts: null }), quiz_attempts: [{ id: 5, enrollmentId: 100, attemptNo: 1, score: null, passed: false, submittedAt: null, startedAt: new Date(), timedOut: false }] });
        prisma.enrollment.findFirst.mockResolvedValue({ id: 100, cohorts: { examConfig: { examSetId: 1, attempts: 3, timeLimitMin: 15, passMark: 80 } } });
        const expiresAt = new Date(Date.now() + 600_000);
        prisma.quizAttempt.findFirst.mockResolvedValueOnce({ id: 5, expiresAt });
        const body = await (await get()).json();
        expect(body).toEqual(expect.objectContaining({ maxAttempts: 3, timeLimit: 15, passingScore: 80, attemptsUsed: 1, attemptsLeft: 2, openAttempt: { id: 5, expiresAt: expiresAt.toISOString() } }));
        expect(JSON.stringify(body.questions)).not.toMatch(/correct/i);
    });

    test('without a round override the quiz values stand; an expired open attempt is not offered', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: null }));
        prisma.enrollment.findFirst.mockResolvedValue({ id: 100, cohorts: null });
        prisma.quizAttempt.findFirst.mockResolvedValueOnce({ id: 6, expiresAt: new Date(Date.now() - 3_600_000) });
        const body = await (await get()).json();
        expect(body).toEqual(expect.objectContaining({ maxAttempts: null, attemptsLeft: null, openAttempt: null }));
    });
});

describe('attempt flow on legacy letter-id quizzes', () => {
    test('the snapshot key matches the option ids the learner sees ("SUM" is right)', () => {
        const shaped = legacyToBankShape(LETTER);
        const snapshot = snapshotQuestion(shaped, { rng: createRng(1), shuffleOptions: true });
        expect(snapshot.options.map((option) => option.id).sort()).toEqual(['a', 'b', 'c']);
        const sum = snapshot.options.find((option) => option.text === 'SUM');
        expect(gradeQuestion(snapshot, { optionId: sum.id }).isCorrect).toBe(true);
        expect(gradeQuestion(snapshot, { optionId: 'b' }).isCorrect).toBe(false);
    });

    test('numeric legacy quizzes keep index ids', () => {
        const snapshot = snapshotQuestion(legacyToBankShape(NUMERIC), { rng: createRng(1) });
        expect(gradeQuestion(snapshot, { optionId: '1' }).isCorrect).toBe(true);
        const multi = snapshotQuestion(legacyToBankShape(MULTI), { rng: createRng(1) });
        expect(gradeQuestion(multi, { optionIds: ['a', 'c'] }).isCorrect).toBe(true);
    });
});
