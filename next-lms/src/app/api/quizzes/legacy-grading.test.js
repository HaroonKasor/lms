/** @jest-environment node */
jest.mock('@/lib/prisma', () => {
    const state = globalThis.__legacyAttempts = [];
    const db = {
        quiz: { findUnique: jest.fn() },
        enrollment: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
        notifications: { create: jest.fn() },
        quizAttempt: {
            attempts: state,
            aggregate: jest.fn(),
            create: jest.fn(async function ({ data }) {
                const attempt = { id: 77 + this.attempts.length, ...data };
                this.attempts.push(attempt);
                return attempt;
            }),
            findFirst: jest.fn(async () => null),
        },
        $queryRaw: jest.fn(async () => [{ status: 'in_progress', completedAt: null, progressPercent: 0 }]),
    };
    db.$transaction = jest.fn(async (work) => {
        const staged = state.slice();
        const tx = { ...db, quizAttempt: { ...db.quizAttempt, attempts: staged } };
        delete tx.$transaction;
        const result = await work(tx);
        state.splice(0, state.length, ...staged);
        return result;
    });
    return { __esModule: true, default: db };
});
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn(), requestCourseCertificate: jest.fn() }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, role: 'learner', isAdmin: false }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/quiz-completion', () => ({
    ...jest.requireActual('@/lib/server/quiz-completion'),
    applyQuizResult: jest.fn(async () => ({ required: false, mode: null, status: 'NONE' })),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { DB_POOL_SIZE, withQuizWriteSlot } from '@/lib/server/db-retry';
import { clearRateLimitKey } from '@/lib/server/rate-limit';
import { GET, POST } from './route';
import { applyQuizResult } from '@/lib/server/quiz-completion';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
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
    clearRateLimitKey('quiz-submit:7');
    clearRateLimitKey('quiz-submit:8');
    prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress', completedAt: null, cohorts: null });
    prisma.enrollment.findUnique.mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, cohorts: null } : null);
    prisma.$queryRaw.mockResolvedValue([{ status: 'in_progress', completedAt: null, progressPercent: 0 }]);
    globalThis.__legacyAttempts.length = 0;
    prisma.quizAttempt.aggregate.mockImplementation(async function () {
        return { _max: { attemptNo: this.attempts.length || null }, _count: { _all: this.attempts.length } };
    });
    applyQuizResult.mockReset().mockResolvedValue({ required: false, mode: null, status: 'NONE' });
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

    test.each(['draft', 'archived'])('rejects a %s quiz without recording an attempt', async (status) => {
        prisma.quiz.findUnique.mockImplementationOnce(async ({ where }) =>
            where.status === 'published' ? null : quiz([LETTER], { status, maxAttempts: null }));
        const response = await submit([0]);
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: { code: 'QUIZ_NOT_FOUND', message: 'ไม่พบแบบทดสอบ' } });
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(globalThis.__legacyAttempts).toHaveLength(0);
        expect(applyQuizResult).not.toHaveBeenCalled();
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

describe.each([
    ['suspended', { status: 'suspended' }, 'NOT_ACTIVE'],
    ['cancelled', { status: 'cancelled' }, 'NOT_ACTIVE'],
    ['window ended', { learningEndAt: new Date(0) }, 'LEARN_WINDOW_EXPIRED'],
])('legacy POST with %s enrollment', (_label, change, code) => {
    function expectNoCompletion() {
        expect(globalThis.__legacyAttempts).toHaveLength(0);
        expect(prisma.quizAttempt.create).not.toHaveBeenCalled();
        expect(applyQuizResult).not.toHaveBeenCalled();
        expect(prisma.enrollment.update).not.toHaveBeenCalled();
        expect(issueCompletedPathCertificates).not.toHaveBeenCalled();
        expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
        expect(requestCourseCertificate).not.toHaveBeenCalled();
        expect(prisma.notifications.create).not.toHaveBeenCalled();
    }

    test('rejects before opening the transaction', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER]));
        const enrollment = { id: 100, status: 'in_progress', courseId: 50, ...change };
        prisma.enrollment.findFirst.mockImplementation(async ({ where }) => {
            if (!where.status) return enrollment;
            const matches = typeof where.status === 'string' ? enrollment.status === where.status : where.status.in.includes(enrollment.status);
            return matches ? enrollment : null;
        });
        const response = await submit([0]);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: { code, message: expect.stringMatching(/[\u0E00-\u0E7F]/) } });
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expectNoCompletion();
    });

    test('rejects under the lock when eligibility changes after the precheck', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER]));
        prisma.$queryRaw.mockResolvedValue([{ status: 'in_progress', completedAt: null, progressPercent: 0, ...change }]);
        prisma.enrollment.findUnique.mockImplementation(async ({ select }) => select.learningEndAt ? { courseId: 50, ...change } : null);
        const response = await submit([0]);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: { code, message: expect.stringMatching(/[\u0E00-\u0E7F]/) } });
        expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
        expectNoCompletion();
    });
});

describe('legacy POST /api/quizzes contention', () => {
    const busy = {
        error: { code: 'PROGRESS_BUSY', message: 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่' },
    };
    let reportError;

    beforeEach(() => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER]));
        reportError = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        reportError.mockRestore();
    });

    test('same-enrollment submissions time out before opening a transaction while another learner can write', async () => {
        jest.useFakeTimers();
        let release;
        let entered;
        const held = new Promise((resolve) => { release = resolve; });
        const writing = new Promise((resolve) => { entered = resolve; });
        const transaction = prisma.$transaction.getMockImplementation();
        prisma.$transaction.mockImplementationOnce(async (work, options) => {
            entered();
            await held;
            return transaction(work, options);
        });
        prisma.enrollment.findFirst.mockImplementation(async ({ where }) => ({
            id: where.userId === 8 ? 200 : 100, status: 'in_progress', cohorts: null,
        }));

        const first = submit([0]);
        try {
            await writing;
            const waiting = submit([0]);
            requireSession.mockResolvedValueOnce({ session: { uid: 8, role: 'learner' }, response: null });
            expect((await submit([0])).status).toBe(200);
            expect(applyQuizResult).toHaveBeenCalledWith(expect.objectContaining({
                userId: 8, enrollment: expect.objectContaining({ id: 200 }),
            }), expect.any(Object));
            await jest.advanceTimersByTimeAsync(2000);
            const response = await waiting;
            expect(response.status).toBe(409);
            expect(await response.json()).toEqual(busy);
            expect(prisma.$transaction).toHaveBeenCalledTimes(2);
        } finally {
            release();
            await first;
            jest.useRealTimers();
        }
        expect((await first).status).toBe(200);
    });

    test('legacy submit times out at the shared quiz write slots before opening a transaction', async () => {
        jest.useFakeTimers();
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        const slots = Array.from({ length: Math.floor(DB_POOL_SIZE / 2) }, () => withQuizWriteSlot(() => held));
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER]));

        const waiting = submit([0]);
        try {
            await jest.advanceTimersByTimeAsync(8000);
            const response = await waiting;
            expect(response.status).toBe(409);
            expect(await response.json()).toEqual(busy);
            expect(prisma.$transaction).not.toHaveBeenCalled();
            expect(globalThis.__legacyAttempts).toHaveLength(0);
        } finally {
            release();
            await Promise.all([...slots, waiting]);
            jest.useRealTimers();
        }
    });

    test('the 61st legacy submission is rate limited before quiz lookup until the minute expires', async () => {
        jest.useFakeTimers();
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: 1 }));
        try {
            expect((await submit([0])).status).toBe(200);
            const exhausted = await Promise.all(Array.from({ length: 59 }, () => submit([0])));
            expect(exhausted.every((response) => response.status === 409)).toBe(true);
            expect(prisma.quiz.findUnique).toHaveBeenCalledTimes(2);
            expect(prisma.enrollment.findFirst).toHaveBeenCalledTimes(2);

            const response = await submit([0]);
            expect(response.status).toBe(429);
            expect(response.headers.get('Retry-After')).toBe('60');
            expect(await response.json()).toEqual({
                error: { code: 'RATE_LIMITED', message: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่' },
            });
            expect(prisma.quiz.findUnique).toHaveBeenCalledTimes(2);
            expect(prisma.enrollment.findFirst).toHaveBeenCalledTimes(2);
            expect(prisma.$transaction).toHaveBeenCalledTimes(60);

            jest.setSystemTime(Date.now() + 60_000);
            expect((await submit([0])).status).toBe(409);
            expect(prisma.quiz.findUnique).toHaveBeenCalledTimes(3);
            expect(prisma.$transaction).toHaveBeenCalledTimes(61);
        } finally {
            jest.useRealTimers();
        }
    });

    test.each([
        ['PROGRESS_BUSY', 'fixture contention', undefined, 1],
        ['P2034', 'Write conflict', undefined, 3],
        ['P2010', 'Deadlock found when trying to get lock', undefined, 3],
        ['P2010', 'Lock wait timeout exceeded', undefined, 3],
        ['P2002', 'Unique conflict', { target: 'uq_certificates_enrollment' }, 1],
        ['P2002', 'Unique conflict', { modelName: 'Certificate', target: ['enrollment_id'] }, 1],
        ['P2002', 'Unique conflict', { driverAdapterError: { cause: { constraint: { index: 'uq_certificate_requests_enrollment' } } } }, 1],
    ])('completion contention (%s: %s) rolls back an attempt with maxAttempts=1', async (code, message, meta, tries) => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: 1 }));
        const error = Object.assign(new Error(message), { code, meta });
        applyQuizResult.mockRejectedValue(error);
        const response = await submit([0]);
        expect(applyQuizResult).toHaveBeenCalledWith(expect.objectContaining({ passed: true, userId: 7 }), expect.objectContaining({ tx: expect.any(Object) }));
        expect(applyQuizResult.mock.calls[0][1].tx).not.toBe(prisma);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(busy);
        expect(globalThis.__legacyAttempts).toHaveLength(0);
        expect(prisma.$transaction).toHaveBeenCalledTimes(tries);
        expect(reportError).not.toHaveBeenCalled();

        applyQuizResult.mockResolvedValue({ required: true, mode: 'auto', status: 'ISSUED' });
        const retry = await submit([0]);
        expect(retry.status).toBe(200);
        expect((await retry.json()).attempt).toMatchObject({ passed: true, attemptsUsed: 1, attemptsLeft: 0, certificate: { status: 'ISSUED' } });
        expect(globalThis.__legacyAttempts).toHaveLength(1);
        expect(globalThis.__legacyAttempts[0]).toMatchObject({ attemptNo: 1, passed: true });
        expect((await submit([0])).status).toBe(409);
        expect(globalThis.__legacyAttempts).toHaveLength(1);
    });

    test.each([
        ['P2024', 'Pool timeout', 503, 'SERVICE_UNAVAILABLE'],
        ['P2028', 'Transaction expired', 503, 'SERVICE_UNAVAILABLE'],
        ['P2028', 'Unexpected transaction state', 500, 'INTERNAL_ERROR'],
    ])('completion failure %s leaves the legacy attempt uncommitted', async (code, message, status, errorCode) => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: 1 }));
        applyQuizResult.mockRejectedValueOnce(Object.assign(new Error(message), { code }));
        const response = await submit([0]);
        expect(response.status).toBe(status);
        expect((await response.json()).error.code).toBe(errorCode);
        if (status === 503) expect(response.headers.get('Retry-After')).toBe('1');
        expect(globalThis.__legacyAttempts).toHaveLength(0);
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(reportError).toHaveBeenCalledTimes(1);
    });

    test('a transient deadlock retries inside the request and commits one attempt', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: 1 }));
        applyQuizResult.mockRejectedValueOnce(Object.assign(new Error('Write conflict'), { code: 'P2034' }));
        const response = await submit([0]);
        expect(response.status).toBe(200);
        expect((await response.json()).attempt).toMatchObject({ passed: true, attemptsUsed: 1, attemptsLeft: 0 });
        expect(prisma.$transaction).toHaveBeenCalledTimes(2);
        expect(globalThis.__legacyAttempts).toHaveLength(1);
        expect(globalThis.__legacyAttempts[0].attemptNo).toBe(1);
    });

    test('parallel submissions colliding on the attempt number return 409 PROGRESS_BUSY', async () => {
        prisma.quizAttempt.create.mockRejectedValueOnce(Object.assign(
            new Error('Unique conflict'),
            { code: 'P2002', meta: { target: 'uq_quiz_attempts_enrollment_quiz_attempt' } },
        ));
        const response = await submit([0]);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(busy);
        expect(applyQuizResult).not.toHaveBeenCalled();
        expect(globalThis.__legacyAttempts).toHaveLength(0);
    });

    test.each([
        ['P2002', 'Unique constraint failed on uq_certificates_enrollment'], // Message alone is insufficient.
        ['P2002', 'Unique constraint failed on unrelated_index'],
        [undefined, 'Unexpected fixture failure'],
    ])('unexpected completion failure (%s) stays a generic 500', async (code, message) => {
        const error = Object.assign(new Error(message), { code });
        applyQuizResult.mockRejectedValueOnce(error);
        const response = await submit([0]);
        expect(applyQuizResult).toHaveBeenCalled();
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' },
        });
        expect(reportError).toHaveBeenCalledWith('[quizzes/POST] failed', { code: error.code, name: error.name });
        expect(globalThis.__legacyAttempts).toHaveLength(0);
    });
});

describe('learner GET /api/quizzes?id=', () => {
    const get = () => GET(new Request('http://localhost/api/quizzes?id=1'));

    test('returns the effective limits and the open attempt', async () => {
        prisma.quiz.findUnique.mockResolvedValue({ ...quiz([LETTER], { maxAttempts: null }), quiz_attempts: [{ id: 5, enrollmentId: 100, attemptNo: 1, score: null, passed: false, submittedAt: null, startedAt: new Date(), timedOut: false }] });
        prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress', cohorts: { examConfig: { examSetId: 1, attempts: 3, timeLimitMin: 15, passMark: 80 } } });
        const expiresAt = new Date(Date.now() + 600_000);
        prisma.quizAttempt.findFirst.mockResolvedValueOnce({ id: 5, expiresAt });
        const body = await (await get()).json();
        expect(body).toEqual(expect.objectContaining({ maxAttempts: 3, timeLimit: 15, passingScore: 80, attemptsUsed: 1, attemptsLeft: 2, openAttempt: { id: 5, expiresAt: expiresAt.toISOString() } }));
        expect(JSON.stringify(body.questions)).not.toMatch(/correct/i);
    });

    test('without a round override the quiz values stand; an expired open attempt is not offered', async () => {
        prisma.quiz.findUnique.mockResolvedValue(quiz([LETTER], { maxAttempts: null }));
        prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress', cohorts: null });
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
