import {
    announcementFor,
    answeredCount,
    answersPayload,
    attemptsLeftFor,
    buildReview,
    canStart,
    cellStatus,
    formatClock,
    initialQuizState,
    quizReducer,
    sanitizeQuizDetail,
    secondsLeft,
    toResult,
    unansweredIndexes,
    unansweredLabels,
} from './machine';
import { localDeadline, readServerStart } from './serverClock';

const staffPayload = {
    id: 7,
    courseId: 50,
    title: 'แบบทดสอบ',
    passingScore: 70,
    timeLimit: 10,
    maxAttempts: 3,
    questions: [
        { id: 1, question: 'ข้อหนึ่ง', options: ['A', 'B'], correctAnswer: 1 },
        { id: 2, question: 'ข้อสอง', options: [{ id: 'a', text: 'SUM' }, { id: 'b', text: 'COUNT' }], correctAnswer: 0 },
        { id: 3, question: 'ข้อสาม', options: ['X', 'Y', 'Z'] },
    ],
    attempts: [{ attemptNo: 2, score: '45', passed: false, submittedAt: '2026-11-13T10:00:00.000Z' }, { attemptNo: 1, score: '30', passed: false, timedOut: true, submittedAt: '2026-11-13T09:00:00.000Z' }],
};

const run = (actions, state = initialQuizState) => actions.reduce(quizReducer, state);
const started = () => run([{ type: 'START', total: 3, startedAt: '2026-11-14T00:00:00.000Z', localStart: 1000, deadline: 601000 }]);

describe('sanitizeQuizDetail', () => {
    it('keeps only the allow-listed fields; answer keys never reach state', () => {
        const quiz = sanitizeQuizDetail(staffPayload);
        expect(JSON.stringify(quiz)).not.toMatch(/correct/i);
        expect(quiz.questions[0]).toEqual({ id: 1, type: 'single_choice', text: 'ข้อหนึ่ง', options: [{ value: 0, label: 'A' }, { value: 1, label: 'B' }] });
        // Object options keep their id as the submitted value.
        expect(quiz.questions[1].options).toEqual([{ value: 'a', label: 'SUM' }, { value: 'b', label: 'COUNT' }]);
        expect(quiz.attempts.map((a) => a.attemptNo)).toEqual([1, 2]);
        expect(quiz.attempts[1].score).toBe(45);
    });

    it('never drops or reorders questions (the server scores by index)', () => {
        const quiz = sanitizeQuizDetail({ ...staffPayload, questions: [{ id: 1, question: 'ไม่มีตัวเลือก', options: [] }, ...staffPayload.questions] });
        expect(quiz.questions).toHaveLength(4);
        expect(quiz.questions[0].options).toEqual([]);
    });

    it('rejects a payload without an id', () => {
        expect(sanitizeQuizDetail({})).toBeNull();
        expect(sanitizeQuizDetail(null)).toBeNull();
    });
});

describe('attempt gating', () => {
    it('counts attempts left and blocks a start when they are used up', () => {
        const quiz = sanitizeQuizDetail(staffPayload);
        expect(attemptsLeftFor(quiz)).toBe(1);
        expect(canStart(quiz)).toBe(true);
        const used = sanitizeQuizDetail({ ...staffPayload, maxAttempts: 2 });
        expect(attemptsLeftFor(used)).toBe(0);
        expect(canStart(used)).toBe(false);
    });

    it('treats a missing maxAttempts as unlimited', () => {
        const quiz = sanitizeQuizDetail({ ...staffPayload, maxAttempts: null });
        expect(attemptsLeftFor(quiz)).toBeNull();
        expect(canStart(quiz)).toBe(true);
    });

    it('cannot start a quiz without questions', () => {
        expect(canStart(sanitizeQuizDetail({ ...staffPayload, questions: [] }))).toBe(false);
    });
});

describe('quizReducer', () => {
    it('navigates within bounds', () => {
        let state = started();
        state = run([{ type: 'NEXT' }, { type: 'NEXT' }, { type: 'NEXT' }], state);
        expect(state.index).toBe(2);
        state = run([{ type: 'PREV' }, { type: 'PREV' }, { type: 'PREV' }], state);
        expect(state.index).toBe(0);
        expect(run([{ type: 'GOTO', index: 2 }], state).index).toBe(2);
        expect(run([{ type: 'GOTO', index: 99 }], state).index).toBe(2);
    });

    it('selects answers and flags questions', () => {
        const state = run([{ type: 'SELECT', index: 0, value: 1 }, { type: 'TOGGLE_FLAG', index: 1 }, { type: 'TOGGLE_FLAG', index: 2 }, { type: 'TOGGLE_FLAG', index: 2 }], started());
        expect(state.answers).toEqual({ 0: 1 });
        expect(state.flags).toEqual({ 1: true });
        expect(answeredCount(state)).toBe(1);
        expect(cellStatus({ ...state, index: 2 }, 1)).toMatchObject({ answered: false, flagged: true, look: 'flagged' });
        expect(cellStatus(state, 0).look).toBe('current');
        expect(cellStatus({ ...state, index: 1 }, 0).look).toBe('answered');
    });

    it('lists the unanswered questions for the confirm dialog, flags marked', () => {
        const state = run([{ type: 'SELECT', index: 0, value: 1 }, { type: 'TOGGLE_FLAG', index: 1 }], started());
        expect(unansweredIndexes(state)).toEqual([1, 2]);
        expect(unansweredLabels(state, 'ทำเครื่องหมายไว้')).toEqual(['2 (ทำเครื่องหมายไว้)', '3']);
    });

    it('confirm → submit → result; a second submit is ignored', () => {
        let state = run([{ type: 'OPEN_CONFIRM' }], started());
        expect(state.confirmOpen).toBe(true);
        state = run([{ type: 'SUBMIT', auto: false }], state);
        expect(state).toMatchObject({ phase: 'submitting', confirmOpen: false, auto: false });
        expect(run([{ type: 'SUBMIT', auto: true }], state)).toBe(state);
        expect(run([{ type: 'SELECT', index: 0, value: 0 }], state)).toBe(state);
        state = run([{ type: 'RESULT', result: { score: 80 } }], state);
        expect(state.phase).toBe('result');
    });

    it('a failed manual submit returns to the questions with answers kept', () => {
        const state = run([{ type: 'SELECT', index: 0, value: 1 }, { type: 'SUBMIT' }, { type: 'SUBMIT_FAILED', error: 'x' }], started());
        expect(state.phase).toBe('taking');
        expect(state.answers).toEqual({ 0: 1 });
    });

    it('a failed auto-submit (time up) only offers a retry', () => {
        let state = run([{ type: 'SUBMIT', auto: true }, { type: 'SUBMIT_FAILED', error: 'x' }], started());
        expect(state.phase).toBe('submitError');
        expect(run([{ type: 'SELECT', index: 0, value: 1 }], state)).toBe(state);
        state = run([{ type: 'RETRY_SUBMIT' }], state);
        expect(state.phase).toBe('submitting');
    });

    it('back to intro resets the attempt', () => {
        const state = run([{ type: 'SELECT', index: 0, value: 1 }, { type: 'BACK_TO_INTRO' }], started());
        expect(state).toEqual(initialQuizState);
    });
});

describe('payload, clock and results', () => {
    it('sends answered questions only, keyed by index', () => {
        expect(answersPayload({ 0: 1, 2: 'b', 9: 0 }, 3)).toEqual({ 0: 1, 2: 'b' });
    });

    it('formats the clock and never goes negative', () => {
        expect(formatClock(754)).toBe('12:34');
        expect(formatClock(3725)).toBe('1:02:05');
        expect(secondsLeft(10_000, 20_000)).toBe(0);
        expect(secondsLeft(10_500, 10_000)).toBe(1);
        expect(secondsLeft(null, 0)).toBeNull();
    });

    it('announces only at the 10, 5 and 1 minute marks', () => {
        expect(announcementFor(601, 600)).toEqual({ minutes: 10 });
        expect(announcementFor(600, 599)).toBeNull();
        expect(announcementFor(301, 300)).toEqual({ minutes: 5 });
        expect(announcementFor(61, 60)).toEqual({ minutes: 1 });
        expect(announcementFor(null, 60)).toBeNull();
    });

    it('maps a passed and a timed-out response', () => {
        const quiz = sanitizeQuizDetail(staffPayload);
        expect(toResult({ success: true, attempt: { score: 80, passed: true, total: 3, correct: 2, attemptsUsed: 3, attemptsLeft: 0 } }, { total: 3, quiz }))
            .toMatchObject({ score: 80, passed: true, correct: 2, attemptsLeft: 0, maxAttempts: 3, serverTimedOut: false, answerKey: null });
        expect(toResult({ code: 'TIME_LIMIT_EXCEEDED', attempt: { timedOut: true, attemptsUsed: 3, attemptsLeft: 0 } }, { total: 3, quiz }))
            .toMatchObject({ serverTimedOut: true, score: null, attemptsLeft: 0 });
        expect(toResult({ attempt: { score: 50, passed: false } }, { total: 3, quiz: { ...quiz, maxAttempts: null } }).attemptsLeft).toBeNull();
    });

    it('builds a review only when the API sent a key', () => {
        const quiz = sanitizeQuizDetail(staffPayload);
        expect(buildReview(quiz.questions, { 0: 1 }, null)).toEqual([]);
        const rows = buildReview(quiz.questions, { 0: 1, 1: 'b' }, { 0: 1, 1: 'a', 2: 2 });
        expect(rows.map((row) => row.status)).toEqual(['correct', 'wrong', 'blank']);
        expect(rows[1]).toMatchObject({ yourAnswer: 'COUNT', keyAnswer: 'SUM' });
    });

    it('starts the clock from the server Date header and ends no later than the server deadline', async () => {
        const server = Date.parse('Sat, 14 Nov 2026 00:00:00 GMT');
        const fetchImpl = jest.fn().mockResolvedValue({ headers: { get: (name) => (name === 'date' ? 'Sat, 14 Nov 2026 00:00:00 GMT' : null) } });
        const clock = await readServerStart('/api/quizzes?id=1', { fetchImpl, now: () => server + 5_000 });
        expect(fetchImpl).toHaveBeenCalledWith('/api/quizzes?id=1', expect.objectContaining({ method: 'HEAD', credentials: 'same-origin' }));
        expect(clock).toEqual({ startedAtMs: server, localStartMs: server + 5_000 });
        expect(localDeadline(clock.localStartMs, 10)).toBe(server + 5_000 + 600_000);
        expect(localDeadline(clock.localStartMs, 0)).toBeNull();
    });

    it('falls back to the local clock when the request fails or the path is not same-origin', async () => {
        expect(await readServerStart('/x', { fetchImpl: jest.fn().mockRejectedValue(new Error('down')), now: () => 7 })).toEqual({ startedAtMs: 7, localStartMs: 7 });
        const fetchImpl = jest.fn();
        expect(await readServerStart('https://evil.test/x', { fetchImpl, now: () => 9 })).toEqual({ startedAtMs: 9, localStartMs: 9 });
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
