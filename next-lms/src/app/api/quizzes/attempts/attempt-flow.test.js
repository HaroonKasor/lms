/** @jest-environment node */

jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: null } }));
jest.mock('@/lib/server/quiz-completion', () => ({
    ...jest.requireActual('@/lib/server/quiz-completion'),
    applyQuizResult: jest.fn(async () => ({ required: false, mode: null, status: 'NONE' })),
}));
jest.mock('@/lib/course-authoring/certificates', () => ({ issueLegacyAutoCertificate: jest.fn(), requestCourseCertificate: jest.fn() }));
jest.mock('@/lib/design-gaps/path-certificates', () => ({ issueCompletedPathCertificates: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/auth', () => ({
    requireSession: jest.fn(async () => {
        const { NextResponse } = await import('next/server');
        return globalThis.__session ? { session: globalThis.__session, response: null } : { session: null, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }),
}));
jest.mock('@/lib/prisma', () => {
    const committed = globalThis.__fake = { quizzes: [], bank: [], legacy: [], enrollments: [], attempts: [], rows: [], certificates: [], notifications: [], nextAttempt: 1, nextRow: 1 };
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const makeDb = (state) => {
        const withRelations = (attempt) => ({
            ...attempt,
            enrollments: state.enrollments.find((e) => e.id === attempt.enrollmentId),
            questions: state.rows.filter((row) => row.attemptId === attempt.id).sort((a, b) => a.seq - b.seq).map(clone),
        });
        const matchAttempt = (where = {}) => (attempt) => {
            if (where.id !== undefined && attempt.id !== Number(where.id)) return false;
            if (where.quizId !== undefined && attempt.quizId !== Number(where.quizId)) return false;
            if (where.enrollmentId !== undefined && attempt.enrollmentId !== Number(where.enrollmentId)) return false;
            if (where.submittedAt === null && attempt.submittedAt) return false;
            if (where.enrollments?.userId !== undefined && state.enrollments.find((e) => e.id === attempt.enrollmentId)?.userId !== where.enrollments.userId) return false;
            if (where.questions?.some && !state.rows.some((row) => row.attemptId === attempt.id)) return false;
            return true;
        };
        const db = {
            quiz: {
                findFirst: jest.fn(async ({ where }) => {
                    const quiz = state.quizzes.find((q) => q.id === Number(where.id) && (!where.status || q.status === where.status));
                    return quiz ? clone(quiz) : null;
                }),
                findUnique: jest.fn(async ({ where }) => {
                    const quiz = state.quizzes.find((q) => q.id === Number(where.id) && (!where.status || q.status === where.status));
                    return quiz ? { ...clone(quiz), questions: [], _count: { drawRules: quiz.drawRules.length, fixedQuestions: quiz.fixedQuestions.length } } : null;
                }),
            },
            enrollment: {
                findUnique: jest.fn(async ({ where, select }) => select.learningEndAt ? state.enrollments.find((e) => e.id === where.id) || null : null),
                findFirst: jest.fn(async ({ where }) => state.enrollments.find((e) => e.userId === where.userId && e.courseId === where.courseId
                    && (where.id === undefined || where.id === e.id)
                    && (where.organization_id === undefined || where.organization_id === e.organization_id)
                    && (!where.status || (typeof where.status === 'string' ? e.status === where.status : where.status.in.includes(e.status)))) || null),
                update: jest.fn(async ({ where, data }) => Object.assign(state.enrollments.find((e) => e.id === where.id), data)),
            },
            section: { findMany: jest.fn(async () => []) },
            user: { findUnique: jest.fn(async () => ({ id: 7, username: 'learner' })) },
            certificate: {
                findUnique: jest.fn(async ({ where }) => state.certificates.find((row) => row.enrollmentId === where.enrollmentId) ?? null),
                create: jest.fn(async ({ data }) => {
                    const row = { id: state.certificates.length + 1, enrollmentId: data.enrollmentId, status: data.status };
                    state.certificates.push(row);
                    return row;
                }),
            },
            notifications: { create: jest.fn(async ({ data }) => state.notifications.push(data.type)) },
            quizQuestion: { findMany: jest.fn(async () => clone(state.legacy)) },
            bankQuestion: {
                findMany: jest.fn(async ({ where }) => clone(state.bank.filter((q) => q.bankId === where.bankId && q.status === 'active'))),
            },
            quizAttempt: {
                findFirst: jest.fn(async ({ where }) => {
                    const found = state.attempts.filter(matchAttempt(where)).sort((a, b) => b.id - a.id)[0];
                    return found ? withRelations(found) : null;
                }),
                count: jest.fn(async ({ where }) => state.attempts.filter(matchAttempt(where)).length),
                create: jest.fn(async ({ data }) => {
                    const attempt = { id: state.nextAttempt++, score: null, submittedAt: null, timedOut: false, ...data };
                    state.attempts.push(attempt);
                    return { id: attempt.id };
                }),
                updateMany: jest.fn(async ({ where, data }) => {
                    const list = state.attempts.filter(matchAttempt(where));
                    list.forEach((a) => Object.assign(a, data));
                    return { count: list.length };
                }),
                update: jest.fn(async ({ where, data }) => Object.assign(state.attempts.find((a) => a.id === Number(where.id)), data)),
            },
            quizAttemptQuestion: {
                createMany: jest.fn(async ({ data }) => { data.forEach((row) => state.rows.push({ id: state.nextRow++, response: null, isCorrect: null, pointsAwarded: null, ...clone(row) })); return { count: data.length }; }),
            },
        };
        db.$queryRaw = jest.fn(async (query, id, enrollmentId) => {
            if (!query.join('').includes('FROM quiz_attempts')) return state.enrollments.filter((e) => e.id === id);
            const attempts = state.attempts.filter(matchAttempt({ quizId: id, enrollmentId }));
            const open = attempts.filter(matchAttempt({ submittedAt: null, questions: { some: {} } }));
            return [{
                attemptsUsed: attempts.length,
                lastAttemptNo: Math.max(0, ...attempts.map((attempt) => attempt.attemptNo)) || null,
                winnerId: Math.max(0, ...open.map((attempt) => attempt.id)) || null,
            }];
        });
        db.$executeRaw = jest.fn(async (query, payload, ...params) => {
            const savingAnswers = query.join('').includes('answered_at');
            const attemptId = params.at(-1);
            const updates = JSON.parse(payload);
            for (const update of updates) {
                const row = state.rows.find((item) => String(item.id) === update.id && item.attemptId === attemptId);
                if (savingAnswers) Object.assign(row, { response: update.response, answeredAt: params[0] });
                else Object.assign(row, { isCorrect: update.correct, pointsAwarded: update.points });
            }
            return updates.length;
        });
        return db;
    };
    const db = makeDb(committed);
    db.$transaction = jest.fn(async (work) => {
        if (typeof work !== 'function') return Promise.all(work);
        const staged = {
            ...committed,
            enrollments: structuredClone(committed.enrollments),
            attempts: structuredClone(committed.attempts),
            rows: structuredClone(committed.rows),
            certificates: structuredClone(committed.certificates),
            notifications: structuredClone(committed.notifications),
        };
        const result = await work(makeDb(staged));
        Object.assign(committed, staged);
        return result;
    });
    return { __esModule: true, default: db };
});

import { applyQuizResult } from '@/lib/server/quiz-completion';
import { issueLegacyAutoCertificate, requestCourseCertificate } from '@/lib/course-authoring/certificates';
import { issueCompletedPathCertificates } from '@/lib/design-gaps/path-certificates';
import prisma from '@/lib/prisma';
import { POST as start } from '../[id]/attempts/route';
import { GET as getAttempt } from './[attemptId]/route';
import { PUT as save } from './[attemptId]/answers/route';
import { POST as submit } from './[attemptId]/submit/route';
import { POST as legacySubmit } from '../route';

const fake = globalThis.__fake;
const LEARNER = { uid: 7, role: 'learner', isAdmin: false };
const SECRET_KEYS = ['answerKey', 'correct', 'correctAnswer', 'explanation', 'isCorrect', 'accepted', 'pointsAwarded'];

const BANK = [
    { id: 11, bankId: 5, status: 'active', version: 1, type: 'single_choice', stem: 'ฟังก์ชันผลรวม', options: [{ id: 'a', text: 'SUM' }, { id: 'b', text: 'AVG' }], answerKey: { correct: ['a'] }, explanation: 'SECRET-EXPLANATION-1', points: '1', exclusionGroup: null },
    { id: 12, bankId: 5, status: 'active', version: 1, type: 'true_false', stem: 'แจ้งเหตุทันที', options: null, answerKey: { correct: ['true'] }, explanation: null, points: '1', exclusionGroup: null },
    { id: 13, bankId: 5, status: 'active', version: 1, type: 'fill_blank', stem: 'Ctrl + ___', options: null, answerKey: { accepted: ['SECRET-ACCEPTED'] }, explanation: null, points: '1', exclusionGroup: null },
    { id: 14, bankId: 5, status: 'active', version: 1, type: 'matching', stem: 'จับคู่', options: { left: [{ id: 'l1', text: 'A' }, { id: 'l2', text: 'B' }], right: [{ id: 'r1', text: '1' }, { id: 'r2', text: '2' }] }, answerKey: { pairs: { l1: 'r2', l2: 'r1' } }, explanation: null, points: '2', exclusionGroup: null },
    { id: 15, bankId: 5, status: 'active', version: 1, type: 'multiple_choice', stem: 'เลือกหลายข้อ', options: [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }, { id: 'c', text: 'z' }], answerKey: { correct: ['a', 'c'] }, explanation: null, points: '1', exclusionGroup: null },
];
const RIGHT = {
    single_choice: { optionId: 'a' }, true_false: { optionId: 'true' }, fill_blank: { text: 'secret-accepted' },
    matching: { pairs: { l1: 'r2', l2: 'r1' } }, multiple_choice: { optionIds: ['c', 'a'] },
};

function quiz(overrides = {}) {
    return {
        id: 4, courseId: 50, sectionId: 1, title: 'สอบ', status: 'published', passingScore: '60', timeLimitMin: 30, maxAttempts: 2,
        shuffleQuestions: true, shuffleOptions: true, reviewMode: 'score',
        course: { id: 50, hasCertificate: false, certificateMode: null, title: 'คอร์ส', organization_id: 1 },
        drawRules: [{ bankId: 5, categoryId: null, difficulty: null, count: 5 }], fixedQuestions: [], ...overrides,
    };
}
const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const params = (values) => ({ params: Promise.resolve(values) });
const startAttempt = async () => start(new Request('http://localhost/api/quizzes/4/attempts', { method: 'POST' }), params({ id: '4' }));
const keysDeep = (value, out = []) => {
    if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { out.push(key); keysDeep(child, out); }
    return out;
};
// Matching right-hand ids are opaque per attempt (security review M3): answer by text.
const pairsByText = (q, byText) => ({ pairs: Object.fromEntries(Object.entries(byText).map(([leftId, text]) => [leftId, q.matching.right.find((item) => item.text === text).id])) });
const responseFor = (q) => (q.type === 'matching' ? pairsByText(q, { l1: '2', l2: '1' }) : RIGHT[q.type]);
const answersFor = (attempt) => attempt.questions.map((q) => ({ questionId: q.id, response: responseFor(q) }));

beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(fake, { quizzes: [quiz()], bank: JSON.parse(JSON.stringify(BANK)), legacy: [], attempts: [], rows: [], certificates: [], notifications: [], nextAttempt: 1, nextRow: 1 });
    fake.enrollments = [{ id: 100, userId: 7, courseId: 50, organization_id: 1, status: 'in_progress', completedAt: null, cohorts: null }];
    globalThis.__session = LEARNER;
    applyQuizResult.mockReset().mockResolvedValue({ required: false, mode: null, status: 'NONE' });
});

test('start draws, snapshots and never sends answer keys (deep scan)', async () => {
    const response = await startAttempt();
    expect(response.status).toBe(201);
    const { attempt } = await response.json();
    expect(attempt).toEqual(expect.objectContaining({ status: 'in_progress', attemptNo: 1, questionCount: 5, timeLimitMin: 30 }));
    expect(new Date(attempt.expiresAt).getTime() - new Date(attempt.startedAt).getTime()).toBe(30 * 60_000);
    expect(keysDeep(attempt).filter((key) => SECRET_KEYS.includes(key))).toEqual([]);
    expect(JSON.stringify(attempt)).not.toMatch(/SECRET-/);
    expect(fake.rows).toHaveLength(5);
    expect(fake.rows.every((row) => row.answerKey)).toBe(true);
    expect(fake.rows.map((row) => row.bankQuestionId).sort()).toEqual(BANK.map((question) => question.id).sort());
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 2_000,
    });
    const tf = attempt.questions.find((q) => q.type === 'true_false');
    expect(tf.options).toEqual([{ id: 'true', text: 'ถูก' }, { id: 'false', text: 'ผิด' }]);
    expect(attempt.questions.find((q) => q.type === 'matching').matching.left).toHaveLength(2);
});

test('a second start resumes the open attempt (200, same id)', async () => {
    const first = (await (await startAttempt()).json()).attempt;
    const again = await startAttempt();
    expect(again.status).toBe(200);
    expect((await again.json()).attempt.id).toBe(first.id);
    expect(fake.attempts).toHaveLength(1);
});

test('attempt and legacy submissions queued behind autosave time out before opening a transaction', async () => {
    const { attempt } = await (await startAttempt()).json();
    prisma.$transaction.mockClear();
    const transaction = prisma.$transaction.getMockImplementation();
    const routeParams = params({ attemptId: String(attempt.id) });
    const body = json({ answers: answersFor(attempt) });

    jest.useFakeTimers();
    let release;
    let entered;
    const held = new Promise((resolve) => { release = resolve; });
    const writing = new Promise((resolve) => { entered = resolve; });
    prisma.$transaction.mockImplementationOnce(async (work, options) => {
        entered();
        await held;
        return transaction(work, options);
    });
    const autosave = save(new Request('http://localhost', { ...body, method: 'PUT' }), routeParams);
    try {
        await writing;
        prisma.quiz.findUnique.mockResolvedValueOnce(quiz({
            id: 5, _count: { drawRules: 0, fixedQuestions: 0 },
            questions: [{ question_type: 'single_choice', choicesJson: ['3', '4'], correct_answer_ids: ['1'] }],
        }));
        const submitting = [
            submit(new Request('http://localhost', body), routeParams),
            legacySubmit(new Request('http://localhost/api/quizzes', json({ quizId: 5, answers: [1] }))),
        ];
        await jest.advanceTimersByTimeAsync(2000);
        for (const busy of await Promise.all(submitting)) {
            expect(busy.status).toBe(409);
            expect((await busy.json()).error.code).toBe('PROGRESS_BUSY');
        }
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    } finally {
        release();
        await autosave;
        jest.useRealTimers();
    }
    expect((await autosave).status).toBe(200);
    expect((await submit(new Request('http://localhost', body), routeParams)).status).toBe(200);
});

test.each(['lock recheck', 'P2002 fallback'])('a start resumes the winner via %s without spending another attempt', async (path) => {
    fake.quizzes = [quiz({ maxAttempts: 1 })];
    expect((await startAttempt()).status).toBe(201);
    // Simulate a winner from another process becoming visible after the open-attempt read.
    prisma.quizAttempt.findFirst.mockResolvedValueOnce(null);
    if (path === 'P2002 fallback') {
        prisma.$transaction.mockRejectedValueOnce(Object.assign(new Error('Duplicate attempt number'), { code: 'P2002' }));
    }

    const resumed = await startAttempt();
    expect(resumed.status).toBe(200);
    expect((await resumed.json()).attempt).toMatchObject({ id: fake.attempts[0].id, attemptNo: 1 });
    expect(fake.attempts).toHaveLength(1);
    expect(fake.rows).toHaveLength(5);
});

test('the snapshot is immutable: bank edits after start change neither text nor grading', async () => {
    const { attempt } = await (await startAttempt()).json();
    for (const question of fake.bank) { question.stem = 'แก้ไขแล้ว'; question.answerKey = { correct: ['b'], accepted: ['other'], pairs: { l1: 'r1', l2: 'r2' } }; }
    const view = await (await getAttempt(new Request('http://localhost'), params({ attemptId: String(attempt.id) }))).json();
    expect(view.attempt.questions.map((q) => q.stem)).not.toContain('แก้ไขแล้ว');
    const done = await (await submit(new Request('http://localhost', json({ answers: answersFor(attempt) })), params({ attemptId: String(attempt.id) }))).json();
    expect(done.attempt.result).toEqual(expect.objectContaining({ score: 100, passed: true, correct: 5, total: 5, pointsEarned: 6, pointsTotal: 6 }));
});

test('every type is graded; review "score" shows isCorrect but never the key', async () => {
    const { attempt } = await (await startAttempt()).json();
    const answers = attempt.questions.map((q) => ({ questionId: q.id, response: q.type === 'matching' ? pairsByText(q, { l1: '1', l2: '2' }) : RIGHT[q.type] }));
    const done = (await (await submit(new Request('http://localhost', json({ answers })), params({ attemptId: String(attempt.id) }))).json()).attempt;
    expect(done.status).toBe('submitted');
    expect(done.result).toEqual(expect.objectContaining({ correct: 4, total: 5, pointsEarned: 4, pointsTotal: 6, score: 66.67, passed: true, attemptsUsed: 1, attemptsLeft: 1 }));
    expect(done.questions.find((q) => q.type === 'matching').isCorrect).toBe(false);
    expect(keysDeep(done).filter((key) => ['answerKey', 'correctAnswer', 'explanation', 'accepted'].includes(key))).toEqual([]);
    expect(applyQuizResult).toHaveBeenCalledWith(expect.objectContaining({ passed: true, userId: 7 }), expect.objectContaining({ tx: expect.any(Object) }));
});

test('submit is idempotent: the second call returns the stored result and grades nothing again', async () => {
    const { attempt } = await (await startAttempt()).json();
    const body = json({ answers: answersFor(attempt) });
    const first = (await (await submit(new Request('http://localhost', body), params({ attemptId: String(attempt.id) }))).json()).attempt;
    const second = (await (await submit(new Request('http://localhost', json({ answers: [] })), params({ attemptId: String(attempt.id) }))).json()).attempt;
    expect(second.result.score).toBe(first.result.score);
    expect(applyQuizResult).toHaveBeenCalledTimes(1);
    const late = await save(new Request('http://localhost', { ...json({ answers: [] }), method: 'PUT' }), params({ attemptId: String(attempt.id) }));
    expect(late.status).toBe(409);
    expect((await late.json()).error.code).toBe('ATTEMPT_SUBMITTED');
});

test('submitting after a completed enrollment window ends keeps one certificate and one set of notifications', async () => {
    const { applyQuizResult: completeQuiz } = jest.requireActual('@/lib/server/quiz-completion');
    const { issueLegacyAutoCertificate: issueCertificate } = jest.requireActual('@/lib/course-authoring/certificates');
    applyQuizResult.mockImplementationOnce(completeQuiz).mockImplementationOnce(completeQuiz);
    issueLegacyAutoCertificate.mockImplementationOnce(issueCertificate).mockImplementationOnce(issueCertificate);
    Object.assign(fake.quizzes[0].course, { hasCertificate: true, certificateMode: 'auto' });

    const post = (attempt, answers) => submit(new Request('http://localhost/api/quizzes/attempts/' + attempt.id + '/submit', json({ answers })), params({ attemptId: String(attempt.id) }));
    const { attempt } = await (await startAttempt()).json();
    const first = await post(attempt, answersFor(attempt));
    expect(first.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenLastCalledWith(expect.any(Function), {
        isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 2_000,
    });
    expect((await first.json()).attempt.result).toMatchObject({ passed: true, certificate: { status: 'ISSUED' } });
    expect(fake.enrollments[0]).toMatchObject({ status: 'completed', progressPercent: 100 });
    const completedAt = fake.enrollments[0].completedAt;
    fake.enrollments[0].learningEndAt = new Date(Date.now() - 1_000);

    const repeat = await post(attempt, []);
    expect(repeat.status).toBe(200);
    expect((await repeat.json()).attempt.result).toMatchObject({ passed: true, attemptsUsed: 1, certificate: null });
    expect(applyQuizResult).toHaveBeenCalledTimes(1);

    const next = await startAttempt();
    expect(next.status).toBe(201);
    const { attempt: retake } = await next.json();
    const finished = await post(retake, answersFor(retake));
    expect(finished.status).toBe(200);
    expect((await finished.json()).attempt.result).toMatchObject({ passed: true, attemptsUsed: 2, certificate: { status: 'ISSUED' } });
    expect(fake.enrollments[0].completedAt).toEqual(completedAt);
    expect(fake.certificates).toEqual([{ id: 1, enrollmentId: 100, status: 'issued' }]);
    expect(fake.notifications).toEqual(['COURSE_COMPLETED', 'CERTIFICATE_ISSUED']);
    expect(applyQuizResult).toHaveBeenCalledTimes(2);
    expect(issueLegacyAutoCertificate).toHaveBeenCalledTimes(2);
});

test.each(['autosave', 'submit'])('a late %s cannot rewrite rows graded by the winning submit', async (path) => {
    const { attempt } = await (await startAttempt()).json();
    const routeParams = params({ attemptId: String(attempt.id) });
    const submittedAt = new Date();
    const responses = new Map(answersFor(attempt).map(({ questionId, response }) => [questionId, response]));
    const gradedRows = fake.rows.map((row) => ({
        ...row,
        response: responses.get(row.id),
        answeredAt: submittedAt,
        isCorrect: true,
        pointsAwarded: Number(row.points),
    }));
    const storedAnswers = attempt.questions.map(({ id, seq }) => ({ seq, response: responses.get(id) }));
    const transaction = prisma.$transaction.getMockImplementation();
    prisma.$transaction.mockImplementationOnce((work, options) => {
        // Another process commits after the precheck and before this transaction locks the enrollment.
        fake.rows = structuredClone(gradedRows);
        Object.assign(fake.attempts[0], { submittedAt, score: 100, passed: true, answersJson: structuredClone(storedAnswers) });
        return transaction(work, options);
    });

    const question = attempt.questions.find((row) => row.type === 'single_choice');
    const body = json({ answers: [{ questionId: question.id, response: { optionId: 'b' } }] });
    const late = path === 'autosave' ? await save(new Request('http://localhost', { ...body, method: 'PUT' }), routeParams)
        : await submit(new Request('http://localhost', body), routeParams);
    expect(late.status).toBe(path === 'autosave' ? 409 : 200);
    if (path === 'autosave') {
        expect(await late.json()).toEqual({ error: { code: 'ATTEMPT_SUBMITTED', message: 'ส่งคำตอบชุดนี้ไปแล้ว' } });
    } else {
        expect((await late.json()).attempt.result).toMatchObject({ score: 100, passed: true });
    }
    expect(fake.rows).toEqual(gradedRows);
    expect(fake.attempts[0].answersJson).toEqual(storedAnswers);
    expect(applyQuizResult).not.toHaveBeenCalled();
});

test.each([
    ['PROGRESS_BUSY', 'fixture contention', undefined, 1],
    ['P2034', 'Write conflict', undefined, 3],
    ['P2010', 'Deadlock found when trying to get lock', undefined, 3],
    ['P2002', 'Unique conflict', { target: 'uq_certificates_enrollment' }, 1],
    ['P2028', 'Transaction expired', undefined, 1],
])('submit completion contention (%s: %s) leaves the same attempt open', async (code, message, meta, tries) => {
    fake.quizzes = [quiz({ maxAttempts: 1 })];
    const { attempt } = await (await startAttempt()).json();
    const routeParams = params({ attemptId: String(attempt.id) });
    const post = (answers) => submit(new Request('http://localhost/api/quizzes/attempts/' + attempt.id + '/submit', json({ answers })), routeParams);
    const answers = answersFor(attempt);
    const questionId = attempt.questions.find((question) => question.type === 'single_choice').id;
    const autosavedResponse = { optionId: 'b' };
    const autosaveBody = json({ answers: [{ questionId, response: autosavedResponse }] });
    const autosave = await save(new Request('http://localhost', { ...autosaveBody, method: 'PUT' }), routeParams);
    expect(autosave.status).toBe(200);
    expect(fake.rows.find((row) => row.id === questionId).response).toEqual(autosavedResponse);
    const previousRows = structuredClone(fake.rows);

    applyQuizResult.mockRejectedValue(Object.assign(new Error(message), { code, meta }));
    const response = await post(answers);
    if (code === 'P2028') {
        expect(response.status).toBe(503);
        expect(response.headers.get('Retry-After')).toBe('1');
        expect(await response.json()).toEqual({ error: { code: 'SERVICE_UNAVAILABLE', message: 'ระบบไม่พร้อมให้บริการชั่วคราว กรุณาลองใหม่อีกครั้ง' } });
    } else {
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: { code: 'PROGRESS_BUSY', message: 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่' } });
    }
    expect(applyQuizResult).toHaveBeenCalledTimes(tries);
    expect(applyQuizResult.mock.calls[0][1].tx).not.toBe(prisma);
    expect(fake.attempts).toHaveLength(1);
    expect(fake.attempts[0]).toMatchObject({ id: attempt.id, submittedAt: null, score: null, passed: false });
    expect(fake.rows).toEqual(previousRows);

    // Resuming still returns this attempt, even though it is the only one allowed.
    const resumed = await startAttempt();
    expect(resumed.status).toBe(200);
    expect((await resumed.json()).attempt.id).toBe(attempt.id);
    applyQuizResult.mockResolvedValue({ required: true, mode: 'auto', status: 'ISSUED' });
    const retry = await post(answers);
    expect(retry.status).toBe(200);
    expect((await retry.json()).attempt).toMatchObject({ id: attempt.id, status: 'submitted', result: { score: 100, passed: true, attemptsUsed: 1, attemptsLeft: 0, certificate: { status: 'ISSUED' } } });
    expect(fake.attempts).toHaveLength(1);
    expect((await post([])).status).toBe(200);
    expect(applyQuizResult).toHaveBeenCalledTimes(tries + 1);
    expect((await startAttempt()).status).toBe(409);
    expect(fake.attempts).toHaveLength(1);
});

test('a transient deadlock retries grading in the same transaction flow', async () => {
    fake.quizzes = [quiz({ maxAttempts: 1 })];
    const { attempt } = await (await startAttempt()).json();
    applyQuizResult.mockRejectedValueOnce(Object.assign(new Error('Write conflict'), { code: 'P2034' }));
    const response = await submit(new Request('http://localhost', json({ answers: answersFor(attempt) })), params({ attemptId: String(attempt.id) }));
    expect(response.status).toBe(200);
    expect((await response.json()).attempt.result).toMatchObject({ score: 100, passed: true, attemptsUsed: 1, attemptsLeft: 0 });
    expect(applyQuizResult).toHaveBeenCalledTimes(2);
    expect(fake.attempts).toHaveLength(1);
});

test('timeout finalization via GET and autosave also maps contention to 409', async () => {
    fake.quizzes = [quiz({ maxAttempts: 1 })];
    const { attempt } = await (await startAttempt()).json();
    const routeParams = params({ attemptId: String(attempt.id) });
    expect((await save(new Request('http://localhost', { ...json({ answers: answersFor(attempt) }), method: 'PUT' }), routeParams)).status).toBe(200);
    fake.attempts[0].expiresAt = new Date(Date.now() - 60_000);
    applyQuizResult.mockRejectedValue(Object.assign(new Error('fixture contention'), { code: 'PROGRESS_BUSY' }));
    for (const response of [
        await getAttempt(new Request('http://localhost'), routeParams),
        await save(new Request('http://localhost', { ...json({ answers: [] }), method: 'PUT' }), routeParams),
    ]) {
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('PROGRESS_BUSY');
        expect(fake.attempts).toHaveLength(1);
        expect(fake.attempts[0].submittedAt).toBeNull();
    }
    applyQuizResult.mockResolvedValue({ required: true, mode: 'auto', status: 'ISSUED' });
    const response = await getAttempt(new Request('http://localhost'), routeParams);
    expect(response.status).toBe(200);
    expect((await response.json()).attempt).toMatchObject({ id: attempt.id, status: 'submitted', result: { passed: true, timedOut: true } });
    expect(fake.attempts).toHaveLength(1);
});

test('review "answers" adds the correct answer and explanation after submit only', async () => {
    fake.quizzes = [quiz({ reviewMode: 'answers' })];
    const { attempt } = await (await startAttempt()).json();
    expect(JSON.stringify(attempt)).not.toMatch(/SECRET-/);
    const done = (await (await submit(new Request('http://localhost', json({})), params({ attemptId: String(attempt.id) }))).json()).attempt;
    const single = done.questions.find((q) => q.type === 'single_choice');
    expect(single).toEqual(expect.objectContaining({ isCorrect: false, correctAnswer: { optionId: 'a' }, explanation: 'SECRET-EXPLANATION-1' }));
    expect(done.result).toEqual(expect.objectContaining({ score: 0, passed: false }));
});

test('autosave validates question ids and response shapes', async () => {
    const { attempt } = await (await startAttempt()).json();
    const put = (answers) => save(new Request('http://localhost', { ...json({ answers }), method: 'PUT' }), params({ attemptId: String(attempt.id) }));
    expect((await (await put([{ questionId: 99999, response: { optionId: 'a' } }])).json()).error.code).toBe('INVALID_ANSWERS');
    const single = attempt.questions.find((q) => q.type === 'single_choice');
    expect((await put([{ questionId: single.id, response: { optionId: 'zz' } }])).status).toBe(400);
    const ok = await put([{ questionId: single.id, response: { optionId: 'a' } }]);
    expect(await ok.json()).toEqual({ saved: 1 });
    const view = (await (await getAttempt(new Request('http://localhost'), params({ attemptId: String(attempt.id) }))).json()).attempt;
    expect(view.questions.find((q) => q.id === single.id).response).toEqual({ optionId: 'a' });
});

test("another learner's attempt is a 404", async () => {
    const { attempt } = await (await startAttempt()).json();
    globalThis.__session = { uid: 8, role: 'learner', isAdmin: false };
    for (const response of [
        await getAttempt(new Request('http://localhost'), params({ attemptId: String(attempt.id) })),
        await submit(new Request('http://localhost', json({})), params({ attemptId: String(attempt.id) })),
        await save(new Request('http://localhost', { ...json({ answers: [] }), method: 'PUT' }), params({ attemptId: String(attempt.id) })),
    ]) {
        expect(response.status).toBe(404);
        expect((await response.json()).error.code).toBe('ATTEMPT_NOT_FOUND');
    }
});

test('no enrolment → 403; anonymous → 401; draft quiz → 404', async () => {
    fake.enrollments = [];
    expect((await (await startAttempt()).json()).error.code).toBe('ENROLLMENT_REQUIRED');
    globalThis.__session = null;
    expect((await startAttempt()).status).toBe(401);
    globalThis.__session = LEARNER;
    fake.quizzes = [quiz({ status: 'draft' })];
    expect((await startAttempt()).status).toBe(404);
});

test('attempts are limited; a shortfall in the bank is a 409 that writes nothing', async () => {
    for (let i = 0; i < 2; i += 1) {
        const { attempt } = await (await startAttempt()).json();
        await submit(new Request('http://localhost', json({})), params({ attemptId: String(attempt.id) }));
    }
    const third = await startAttempt();
    expect(third.status).toBe(409);
    expect((await third.json()).error.code).toBe('ATTEMPTS_EXHAUSTED');

    Object.assign(fake, { attempts: [], rows: [] });
    fake.quizzes = [quiz({ drawRules: [{ bankId: 5, categoryId: null, difficulty: null, count: 6 }] })];
    const short = await startAttempt();
    expect(short.status).toBe(409);
    expect((await short.json()).error.code).toBe('INSUFFICIENT_QUESTIONS');
    expect(fake.attempts).toHaveLength(0);
});

const BLOCKED_ENROLLMENTS = [
    ['suspended', { status: 'suspended' }, 'NOT_ACTIVE'],
    ['cancelled', { status: 'cancelled' }, 'NOT_ACTIVE'],
    ['window ended', { learningEndAt: new Date(0) }, 'LEARN_WINDOW_EXPIRED'],
    ['pending approval', { status: 'pending' }, 'PENDING_APPROVAL'],
    ['window not started', { learningStartAt: new Date('2100-01-01') }, 'LEARN_WINDOW_NOT_STARTED'],
];

function expectNoCompletion() {
    expect(fake.attempts).toHaveLength(1);
    expect(fake.attempts[0]).toMatchObject({ submittedAt: null, score: null, passed: false });
    expect(fake.enrollments[0].status).not.toBe('completed');
    expect(fake.rows.every((row) => row.isCorrect === null && row.pointsAwarded === null)).toBe(true);
    expect(applyQuizResult).not.toHaveBeenCalled();
    expect(prisma.enrollment.update).not.toHaveBeenCalled();
    expect(issueCompletedPathCertificates).not.toHaveBeenCalled();
    expect(issueLegacyAutoCertificate).not.toHaveBeenCalled();
    expect(requestCourseCertificate).not.toHaveBeenCalled();
    expect(prisma.notifications.create).not.toHaveBeenCalled();
}

describe.each(BLOCKED_ENROLLMENTS)('open attempt with %s enrollment', (_label, change, code) => {
    test('start rejects the enrollment at precheck and again when it changes before the lock', async () => {
        const [enrollment] = fake.enrollments;
        const active = { ...enrollment };
        Object.assign(enrollment, change);
        const rejected = await startAttempt();
        expect(rejected.status).toBe(403);
        expect((await rejected.json()).error.code).toBe(code);
        expect(prisma.$transaction).not.toHaveBeenCalled();

        fake.enrollments[0] = active;
        const transaction = prisma.$transaction.getMockImplementation();
        prisma.$transaction.mockImplementationOnce((work, options) => {
            Object.assign(fake.enrollments[0], change);
            return transaction(work, options);
        });
        const rejectedUnderLock = await startAttempt();
        expect(rejectedUnderLock.status).toBe(403);
        expect((await rejectedUnderLock.json()).error.code).toBe(code);
        expect(fake.attempts).toHaveLength(0);
        expect(fake.rows).toHaveLength(0);
    });

    test.each(['submit', 'timed-out GET', 'autosave', 'timed-out autosave'])('%s refuses without finalizing or changing answers', async (path) => {
        const { attempt } = await (await startAttempt()).json();
        const routeParams = params({ attemptId: String(attempt.id) });
        const put = (answers) => save(new Request('http://localhost', { ...json({ answers }), method: 'PUT' }), routeParams);
        if (path.startsWith('timed-out')) {
            expect((await put(answersFor(attempt))).status).toBe(200);
            fake.attempts[0].expiresAt = new Date(Date.now() - 60_000);
        }
        const previousRows = structuredClone(fake.rows);
        Object.assign(fake.enrollments[0], change);
        const response = path === 'submit' ? await submit(new Request('http://localhost', json({ answers: answersFor(attempt) })), routeParams)
            : path === 'timed-out GET' ? await getAttempt(new Request('http://localhost'), routeParams)
                : await put(answersFor(attempt));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: { code, message: expect.stringMatching(/[\u0E00-\u0E7F]/) } });
        expect(fake.rows).toEqual(previousRows);
        expectNoCompletion();
    });

    test.each(['submit', 'autosave', 'timed-out GET'])('%s refuses a change between precheck and the enrollment lock', async (path) => {
        const { attempt } = await (await startAttempt()).json();
        const routeParams = params({ attemptId: String(attempt.id) });
        expect((await save(new Request('http://localhost', { ...json({ answers: answersFor(attempt) }), method: 'PUT' }), routeParams)).status).toBe(200);
        if (path === 'timed-out GET') fake.attempts[0].expiresAt = new Date(Date.now() - 60_000);
        const previousRows = structuredClone(fake.rows);
        const transaction = prisma.$transaction.getMockImplementation();
        prisma.$transaction.mockImplementationOnce((work, options) => {
            Object.assign(fake.enrollments[0], change);
            return transaction(work, options);
        });
        const body = json({ answers: answersFor(attempt) });
        const response = path === 'submit' ? await submit(new Request('http://localhost', body), routeParams)
            : path === 'autosave' ? await save(new Request('http://localhost', { ...body, method: 'PUT' }), routeParams)
                : await getAttempt(new Request('http://localhost'), routeParams);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: { code, message: expect.stringMatching(/[\u0E00-\u0E7F]/) } });
        expect(fake.rows).toEqual(previousRows);
        expectNoCompletion();
    });
});

test('after the deadline (+ grace) saving is refused and the attempt is finalised as timed out', async () => {
    const { attempt } = await (await startAttempt()).json();
    fake.attempts[0].expiresAt = new Date(Date.now() - 60_000).toISOString();
    const late = await save(new Request('http://localhost', { ...json({ answers: answersFor(attempt) }), method: 'PUT' }), params({ attemptId: String(attempt.id) }));
    expect(late.status).toBe(409);
    expect((await late.json()).error.code).toBe('ATTEMPT_EXPIRED');
    expect(fake.attempts[0]).toEqual(expect.objectContaining({ timedOut: true, passed: false }));
    expect(fake.attempts[0].submittedAt).toBeTruthy();
});

test('an EXAM round examConfig overrides time, attempts and review for its exam set', async () => {
    fake.enrollments[0].cohorts = { examConfig: { examSetId: 4, timeLimitMin: 10, attempts: 1, showAnswers: true, passMark: 90 } };
    const { attempt } = await (await startAttempt()).json();
    expect(attempt.timeLimitMin).toBe(10);
    expect(attempt.reviewMode).toBe('answers');
    const done = (await (await submit(new Request('http://localhost', json({ answers: answersFor(attempt).slice(0, 4) })), params({ attemptId: String(attempt.id) }))).json()).attempt;
    expect(done.result).toEqual(expect.objectContaining({ attemptsLeft: 0, passed: false }));
    expect((await startAttempt()).status).toBe(409);
});

test('legacy quizzes run through the same flow (index option ids), essay skipped', async () => {
    fake.quizzes = [quiz({ drawRules: [], fixedQuestions: [], shuffleOptions: false, shuffleQuestions: false })];
    fake.legacy = [
        { id: 1, questionText: 'สองบวกสอง', question_type: 'single_choice', choicesJson: ['3', '4'], correct_answer_ids: ['1'] },
        { id: 2, questionText: 'อธิบาย', question_type: 'essay', choicesJson: [], correct_answer_ids: [] },
    ];
    const { attempt } = await (await startAttempt()).json();
    expect(attempt.questions).toHaveLength(1);
    expect(attempt.questions[0].options).toEqual([{ id: '0', text: '3' }, { id: '1', text: '4' }]);
    const done = (await (await submit(new Request('http://localhost', json({ answers: [{ questionId: attempt.questions[0].id, response: { optionId: '1' } }] })), params({ attemptId: String(attempt.id) }))).json()).attempt;
    expect(done.result.score).toBe(100);
});

test('the legacy submit refuses bank-backed quizzes', async () => {
    const response = await legacySubmit(new Request('http://localhost/api/quizzes', json({ quizId: 4, answers: [0] })));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('ATTEMPT_FLOW_REQUIRED');
});
