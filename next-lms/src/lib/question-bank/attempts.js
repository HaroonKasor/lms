// Learner attempt flow (phase4-question-bank.md §6). Questions are drawn and
// frozen into quiz_attempt_questions when the attempt starts; grading only
// ever reads that snapshot, so bank edits never change a running or finished
// attempt. Answer keys never leave this module before submit.
import crypto from 'node:crypto';
import prisma from '@/lib/prisma';
import { attemptsLeft, GRACE_MS } from '@/lib/design-gaps/quiz';
import {
    applyQuizResult, assertLearnableEnrollment, QUIZ_COMPLETION_ENROLLMENT_SELECT, QUIZ_ENROLLMENT_ACCESS_SELECT,
    withLockedQuizEnrollment, withQuizCompletionTransaction,
} from '@/lib/server/quiz-completion';
import { withProgressWriteQueue, withQuizReadSlot, withQuizWriteSlot } from '@/lib/server/db-retry';
import { qbError } from './errors';
import { dbJson } from './db-json';
import { cleanResponse, createRng, drawQuestions, gradeQuestion, learnerQuestionView, legacyToBankShape, scoreOf, snapshotQuestion } from './engine';

const MAX_POOL = 2000;
const MAX_ANSWERS = 200;
const pendingQuizLoads = new Map();
const BANK_CONTENT_SELECT = { id: true, type: true, stem: true, mediaUrl: true, options: true, answerKey: true, explanation: true, points: true, exclusionGroup: true, version: true };

const QUIZ_SETTINGS_SELECT = {
    id: true, courseId: true, sectionId: true, title: true, status: true, passingScore: true, timeLimitMin: true, maxAttempts: true,
    shuffleQuestions: true, shuffleOptions: true, reviewMode: true,
    course: { select: { id: true, hasCertificate: true, certificateMode: true, title: true, organization_id: true } },
};

const QUIZ_SELECT = {
    ...QUIZ_SETTINGS_SELECT,
    drawRules: { select: { bankId: true, categoryId: true, difficulty: true, count: true }, orderBy: { orderNo: 'asc' } },
    fixedQuestions: { select: { orderNo: true, bankQuestion: { select: { ...BANK_CONTENT_SELECT, status: true, bank: { select: { status: true } } } } }, orderBy: { orderNo: 'asc' } },
};

const ATTEMPT_VIEW_SELECT = {
    id: true, quizId: true, enrollmentId: true, attemptNo: true, score: true, passed: true, submittedAt: true, startedAt: true, expiresAt: true, timedOut: true,
    questions: {
        select: { id: true, seq: true, type: true, stem: true, mediaUrl: true, options: true, answerKey: true, explanation: true, points: true, response: true, isCorrect: true, pointsAwarded: true },
        orderBy: { seq: 'asc' },
    },
};
const ATTEMPT_SELECT = {
    ...ATTEMPT_VIEW_SELECT,
    enrollments: { select: { userId: true, status: true, completedAt: true, id: true, cohorts: { select: { examConfig: true } } } },
};

/** Quiz settings for this learner: an EXAM round's examConfig overrides the quiz. */
export function effectiveSettings(quiz, examConfig) {
    const settings = {
        timeLimitMin: quiz.timeLimitMin || null,
        passingScore: Number(quiz.passingScore ?? 70),
        maxAttempts: quiz.maxAttempts ?? null,
        shuffleQuestions: Boolean(quiz.shuffleQuestions),
        shuffleOptions: Boolean(quiz.shuffleOptions),
        reviewMode: quiz.reviewMode || 'score',
    };
    if (examConfig && typeof examConfig === 'object' && Number(examConfig.examSetId) === Number(quiz.id)) {
        if (Number.isInteger(Number(examConfig.timeLimitMin)) && Number(examConfig.timeLimitMin) > 0) settings.timeLimitMin = Number(examConfig.timeLimitMin);
        if (Number.isFinite(Number(examConfig.passMark))) settings.passingScore = Number(examConfig.passMark);
        if (Number.isInteger(Number(examConfig.attempts)) && Number(examConfig.attempts) > 0) settings.maxAttempts = Number(examConfig.attempts);
        if (typeof examConfig.shuffleQuestions === 'boolean') settings.shuffleQuestions = examConfig.shuffleQuestions;
        if (typeof examConfig.shuffleAnswers === 'boolean') settings.shuffleOptions = examConfig.shuffleAnswers;
        if (examConfig.showAnswers === true) settings.reviewMode = 'answers';
    }
    return settings;
}

function isPastDeadline(attempt, now = new Date()) {
    return Boolean(attempt.expiresAt) && now.getTime() > new Date(attempt.expiresAt).getTime() + GRACE_MS;
}

async function loadQuiz(quizId, forStart = false) {
    const key = forStart ? 'published:' + quizId : quizId;
    const pending = pendingQuizLoads.get(key);
    if (pending) return pending;
    // Share in-flight definition reads for learners working on the same quiz.
    const load = prisma.quiz.findFirst({
        where: forStart ? { id: quizId, status: 'published' } : { id: quizId },
        select: forStart ? QUIZ_SELECT : QUIZ_SETTINGS_SELECT,
    });
    pendingQuizLoads.set(key, load);
    try {
        return await load;
    } finally {
        pendingQuizLoads.delete(key);
    }
}

// The player's approval and learning-window rule also applies to open attempts.
export async function requireQuizEnrollment({ userId, quiz, enrollmentId, checkOpenAttempt = false, forCompletion = false }) {
    const enrollment = await prisma.enrollment.findFirst({
        where: {
            ...(enrollmentId === undefined ? {} : { id: enrollmentId }),
            userId, courseId: quiz.courseId, organization_id: quiz.course.organization_id,
        },
        select: {
            ...QUIZ_ENROLLMENT_ACCESS_SELECT, id: true, status: true, completedAt: true,
            ...(forCompletion && {
                ...QUIZ_COMPLETION_ENROLLMENT_SELECT,
                courses: { select: { ...QUIZ_ENROLLMENT_ACCESS_SELECT.courses.select, ...QUIZ_COMPLETION_ENROLLMENT_SELECT.courses.select } },
            }),
            cohorts: { select: {
                ...QUIZ_ENROLLMENT_ACCESS_SELECT.cohorts.select, examConfig: true,
                ...(forCompletion && QUIZ_COMPLETION_ENROLLMENT_SELECT.cohorts.select),
            } },
            ...(checkOpenAttempt ? { _count: { select: { quiz_attempts: { where: { quizId: quiz.id, submittedAt: null } } } } } : {}),
        },
    });
    assertLearnableEnrollment(enrollment);
    return enrollment;
}

async function loadOwnAttempt(session, attemptId, select = ATTEMPT_SELECT) {
    const attempt = await prisma.quizAttempt.findFirst({ where: { id: attemptId, enrollments: { userId: session.uid } }, select });
    if (!attempt || attempt.questions.length === 0) throw qbError('ATTEMPT_NOT_FOUND', 'ไม่พบการทำแบบทดสอบนี้');
    return attempt;
}

/** The candidate questions (bank-shaped) of one quiz, as rule pools. */
export async function loadQuestionPools(quiz, db = prisma) {
    const isBank = quiz.drawRules.length > 0 || quiz.fixedQuestions.length > 0;
    if (!isBank) {
        const legacy = await db.quizQuestion.findMany({ where: { quizId: quiz.id }, orderBy: { orderNo: 'asc' }, select: { id: true, questionText: true, question_type: true, choicesJson: true, correct_answer_ids: true } });
        return { fixed: legacy.map(legacyToBankShape).filter(Boolean), rules: [] };
    }
    const fixed = quiz.fixedQuestions
        .map((row) => row.bankQuestion)
        .filter((question) => question && question.status === 'active' && question.bank?.status === 'active');
    const rules = [];
    for (const rule of quiz.drawRules) {
        const candidates = await db.bankQuestion.findMany({
            where: { bankId: rule.bankId, status: 'active', bank: { status: 'active' }, ...(rule.categoryId ? { categoryId: rule.categoryId } : {}), ...(rule.difficulty ? { difficulty: rule.difficulty } : {}) },
            select: BANK_CONTENT_SELECT,
            take: MAX_POOL,
        });
        rules.push({ count: rule.count, candidates });
    }
    return { fixed, rules };
}

function attemptView(attempt, settings, { result = null } = {}) {
    const submitted = Boolean(attempt.submittedAt);
    return {
        id: Number(attempt.id),
        quizId: Number(attempt.quizId),
        status: submitted ? 'submitted' : 'in_progress',
        attemptNo: attempt.attemptNo,
        startedAt: attempt.startedAt,
        expiresAt: attempt.expiresAt ?? null,
        submittedAt: attempt.submittedAt ?? null,
        timeLimitMin: settings.timeLimitMin,
        reviewMode: settings.reviewMode,
        questionCount: attempt.questions.length,
        questions: attempt.questions.map((row) => learnerQuestionView(row, { submitted, reviewMode: settings.reviewMode })),
        ...(submitted ? { result: result || storedResult(attempt) } : {}),
    };
}

function storedResult(attempt) {
    const totals = scoreOf(attempt.questions);
    return {
        score: Number(attempt.score ?? totals.score),
        passed: Boolean(attempt.passed),
        correct: totals.correct,
        total: totals.total,
        pointsEarned: totals.pointsEarned,
        pointsTotal: totals.pointsTotal,
        timedOut: Boolean(attempt.timedOut),
    };
}

function withAttemptWrite(enrollmentId, work) {
    return withProgressWriteQueue(`quiz:${enrollmentId}`, work);
}

async function withOwnAttemptWrite(session, attemptId, now, forSubmit, work) {
    const owner = await withQuizReadSlot(() => prisma.quizAttempt.findFirst({
        where: { id: attemptId, enrollments: { userId: session.uid } },
        select: { enrollmentId: true },
    }));
    if (!owner) throw qbError('ATTEMPT_NOT_FOUND', 'ไม่พบการทำแบบทดสอบนี้');
    return withAttemptWrite(owner.enrollmentId, async () => {
        const context = await withQuizReadSlot(async () => {
            const attempt = await loadOwnAttempt(session, attemptId);
            if (attempt.submittedAt && !forSubmit) throw qbError('ATTEMPT_SUBMITTED', 'ส่งคำตอบชุดนี้ไปแล้ว');
            const { quiz, settings } = await settingsForAttempt(attempt);
            const expired = isPastDeadline(attempt, now);
            const enrollment = attempt.submittedAt ? null : await requireQuizEnrollment({
                userId: session.uid, quiz, enrollmentId: attempt.enrollmentId, forCompletion: forSubmit || expired,
            });
            return { attempt, quiz, settings, expired, enrollment };
        });
        return work(context);
    });
}

/** POST /api/quizzes/:id/attempts — start, or resume the caller's open attempt. */
export async function startAttempt(session, quizId, { seed = crypto.randomBytes(4).readUInt32LE(0), now = new Date() } = {}) {
    const { quiz, enrollment } = await withQuizReadSlot(async () => {
        const quiz = await loadQuiz(quizId, true);
        if (!quiz) throw qbError('QUIZ_NOT_FOUND', 'ไม่พบแบบทดสอบ');
        const enrollment = await requireQuizEnrollment({ userId: session.uid, quiz, checkOpenAttempt: true });
        return { quiz, enrollment };
    });
    return withAttemptWrite(enrollment.id, async () => {
        const settings = effectiveSettings(quiz, enrollment.cohorts?.examConfig);
        const openQuery = { where: { quizId, enrollmentId: enrollment.id, submittedAt: null, questions: { some: {} } }, select: { id: true }, orderBy: { id: 'desc' } };
        // Skip the extra read for a new attempt. The locked query still checks for a concurrent winner.
        const prior = enrollment._count?.quiz_attempts === 0 ? null : await prisma.quizAttempt.findFirst(openQuery);
        if (prior) {
            const attempt = await loadOwnAttempt(session, prior.id);
            if (!attempt.submittedAt && !isPastDeadline(attempt, now)) return { created: false, attempt: attemptView(attempt, settings) };
            if (!attempt.submittedAt) await finalizeAttempt(session, attempt, quiz, settings, now);
        }
        const started = await findOrCreateAttempt(quiz, enrollment, settings, openQuery, { seed, now });
        const attempt = await loadOwnAttempt(session, started.id, ATTEMPT_VIEW_SELECT);
        return { created: started.created, attempt: attemptView(attempt, settings) };
    });
}

async function findOrCreateAttempt(quiz, enrollment, settings, openQuery, { seed, now }) {
    const quizId = quiz.id;
    const expiresAt = settings.timeLimitMin ? new Date(now.getTime() + settings.timeLimitMin * 60_000) : null;
    try {
        return await withLockedQuizEnrollment(enrollment, async ({ tx }) => {
            const [used] = await tx.$queryRaw`
                SELECT COUNT(*) AS attemptsUsed, MAX(attempt.attempt_no) AS lastAttemptNo,
                    MAX(CASE WHEN attempt.submitted_at IS NULL AND EXISTS (
                        SELECT 1 FROM quiz_attempt_questions AS question WHERE question.attempt_id = attempt.id
                    ) THEN attempt.id END) AS winnerId
                FROM quiz_attempts AS attempt
                WHERE attempt.quiz_id = ${quizId} AND attempt.enrollment_id = ${enrollment.id}
            `;
            if (used.winnerId !== null) return { created: false, id: used.winnerId };
            if (settings.maxAttempts !== null && Number(used.attemptsUsed) >= settings.maxAttempts) {
                throw qbError('ATTEMPTS_EXHAUSTED', 'ทำแบบทดสอบครบจำนวนครั้งที่กำหนดแล้ว');
            }

            const pools = await loadQuestionPools(quiz, tx);
            if (pools.fixed.length === 0 && pools.rules.length === 0) throw qbError('EMPTY_QUIZ', 'แบบทดสอบนี้ยังไม่มีคำถาม', null, 400);
            const rng = createRng(seed);
            const drawn = drawQuestions({ fixed: pools.fixed, rules: pools.rules, rng, shuffleQuestions: settings.shuffleQuestions });
            if (drawn.length === 0) throw qbError('EMPTY_QUIZ', 'แบบทดสอบนี้ยังไม่มีคำถาม', null, 400);

            const created = await tx.quizAttempt.create({
                data: { quizId, enrollmentId: enrollment.id, course_id: quiz.courseId, attemptNo: Number(used.lastAttemptNo || 0) + 1, startedAt: now, expiresAt, passed: false },
                select: { id: true },
            });
            const questions = drawn.map((question, index) => {
                const snapshot = snapshotQuestion(question, { rng, shuffleOptions: settings.shuffleOptions });
                return {
                    attemptId: created.id,
                    seq: index + 1,
                    bankQuestionId: question.legacyQuestionId ? null : question.id,
                    legacyQuestionId: question.legacyQuestionId ?? null,
                    questionVersion: question.version ?? 1,
                    ...snapshot,
                    options: dbJson(snapshot.options),
                };
            });
            await tx.quizAttemptQuestion.createMany({ data: questions });
            return { created: true, id: created.id };
        }, withQuizWriteSlot);
    } catch (error) {
        // A parallel start won the attempt number: hand back its attempt.
        if (error?.code === 'P2002') {
            const winner = await prisma.quizAttempt.findFirst(openQuery);
            if (winner) return { created: false, id: winner.id };
        }
        throw error;
    }
}

async function settingsForAttempt(attempt) {
    const quiz = await loadQuiz(attempt.quizId);
    if (!quiz) throw qbError('ATTEMPT_NOT_FOUND', 'ไม่พบการทำแบบทดสอบนี้');
    return { quiz, settings: effectiveSettings(quiz, attempt.enrollments?.cohorts?.examConfig) };
}

/** GET /api/quizzes/attempts/:attemptId */
export async function getAttempt(session, attemptId, { now = new Date() } = {}) {
    let attempt = await loadOwnAttempt(session, attemptId);
    const { quiz, settings } = await settingsForAttempt(attempt);
    if (!attempt.submittedAt && isPastDeadline(attempt, now)) {
        const governingEnrollment = await requireQuizEnrollment({ userId: session.uid, quiz, enrollmentId: attempt.enrollmentId, forCompletion: true });
        const outcome = await withAttemptWrite(attempt.enrollmentId, () => finalizeAttempt(session, attempt, quiz, settings, now, { governingEnrollment }));
        attempt = outcome?.attempt ?? await loadOwnAttempt(session, attemptId);
    }
    return attemptView(attempt, settings);
}

function parseAnswers(attempt, answers) {
    if (answers === undefined) return [];
    if (!Array.isArray(answers) || answers.length > MAX_ANSWERS) throw qbError('INVALID_ANSWERS', 'รูปแบบคำตอบไม่ถูกต้อง', 'answers');
    const byId = new Map(attempt.questions.map((row) => [String(row.id), row]));
    const seen = new Set();
    return answers.map((answer) => {
        const row = byId.get(String(answer?.questionId));
        if (!row || seen.has(String(row.id))) throw qbError('INVALID_ANSWERS', 'มีคำตอบของคำถามที่ไม่อยู่ในชุดนี้', 'answers');
        seen.add(String(row.id));
        return { row, response: cleanResponse(row.type, answer.response ?? null, row) };
    });
}

async function writeAnswers(tx, attemptId, updates, now) {
    if (!updates.length) return;
    // Bind the validated answers as one payload to avoid a round trip per question.
    const answers = JSON.stringify(updates.map(({ row, response }) => ({ id: String(row.id), response })));
    await tx.$executeRaw`
        UPDATE quiz_attempt_questions AS question
        JOIN JSON_TABLE(${answers}, '$[*]' COLUMNS (
            id BIGINT UNSIGNED PATH '$.id',
            response JSON PATH '$.response'
        )) AS saved ON saved.id = question.id
        SET question.response = saved.response, question.answered_at = ${now}
        WHERE question.attempt_id = ${attemptId}
    `;
}

/** PUT /api/quizzes/attempts/:attemptId/answers (autosave). */
export async function saveAnswers(session, attemptId, answers, { now = new Date() } = {}) {
    return withOwnAttemptWrite(session, attemptId, now, false, async ({ attempt, quiz, settings, expired, enrollment }) => {
        if (expired) {
            await finalizeAttempt(session, attempt, quiz, settings, now, { governingEnrollment: enrollment });
            throw qbError('ATTEMPT_EXPIRED', 'หมดเวลาทำแบบทดสอบแล้ว ระบบส่งคำตอบที่บันทึกไว้ให้แล้ว');
        }
        const updates = parseAnswers(attempt, answers);
        await withLockedQuizEnrollment(enrollment, async ({ tx }) => {
            const open = await tx.quizAttempt.count({ where: { id: attempt.id, submittedAt: null } });
            if (!open) throw qbError('ATTEMPT_SUBMITTED', 'ส่งคำตอบชุดนี้ไปแล้ว');
            await writeAnswers(tx, attempt.id, updates, now);
        }, withQuizWriteSlot);
        return { saved: updates.length };
    });
}

async function finalizeAttempt(session, attempt, quiz, settings, now, { updates = [], governingEnrollment } = {}) {
    const enrollment = attempt.enrollments;
    return withQuizCompletionTransaction({ quiz, enrollment, governingEnrollment, withSlot: withQuizWriteSlot }, async (transaction) => {
        const { tx } = transaction;
        const fresh = await tx.quizAttempt.findFirst({ where: { id: attempt.id, enrollments: { userId: session.uid } }, select: ATTEMPT_VIEW_SELECT });
        if (!fresh) throw qbError('ATTEMPT_NOT_FOUND', 'ไม่พบการทำแบบทดสอบนี้');
        if (fresh.submittedAt) return null;
        const timedOut = isPastDeadline(fresh, now);
        const finalUpdates = timedOut ? [] : updates;
        const finalAnswers = new Map(finalUpdates.map(({ row, response }) => [row.id, response]));
        const graded = fresh.questions.map((row) => {
            const response = finalAnswers.has(row.id) ? finalAnswers.get(row.id) : row.response;
            return { ...row, response, ...gradeQuestion(row, response) };
        });
        const totals = scoreOf(graded);
        const passed = totals.score >= settings.passingScore;
        const claim = await tx.quizAttempt.updateMany({
            where: { id: fresh.id, submittedAt: null },
            data: {
                submittedAt: now, score: totals.score, passed, timedOut,
                answersJson: graded.map((row) => ({ seq: row.seq, response: row.response ?? null })),
            },
        });
        if (claim.count !== 1) return null;
        await writeAnswers(tx, fresh.id, finalUpdates, now);
        const grades = JSON.stringify(graded.map((row) => ({ id: String(row.id), correct: row.isCorrect, points: row.pointsAwarded })));
        await tx.$executeRaw`
            UPDATE quiz_attempt_questions AS question
            JOIN JSON_TABLE(${grades}, '$[*]' COLUMNS (
                id BIGINT UNSIGNED PATH '$.id',
                is_correct BOOLEAN PATH '$.correct',
                points_awarded DECIMAL(6,2) PATH '$.points'
            )) AS grade ON grade.id = question.id
            SET question.is_correct = grade.is_correct, question.points_awarded = grade.points_awarded
            WHERE question.attempt_id = ${fresh.id}
        `;
        const certificate = await applyQuizResult({ quiz, enrollment, userId: session.uid, passed }, transaction);
        return {
            certificate,
            attempt: { ...fresh, questions: graded, submittedAt: now, score: totals.score, passed, timedOut },
        };
    });
}

/** POST /api/quizzes/attempts/:attemptId/submit — grades once; repeats return the stored result. */
export async function submitAttempt(session, attemptId, answers, { now = new Date() } = {}) {
    return withOwnAttemptWrite(session, attemptId, now, true, async ({ attempt, quiz, settings, expired, enrollment }) => {
        let outcome = null;
        if (!attempt.submittedAt) {
            // Answers sent after the deadline (+ grace) are ignored; what was saved counts.
            const updates = expired ? [] : parseAnswers(attempt, answers);
            outcome = await finalizeAttempt(session, attempt, quiz, settings, now, { updates, governingEnrollment: enrollment });
        }
        const finished = outcome?.attempt ?? (attempt.submittedAt ? attempt : await loadOwnAttempt(session, attemptId));
        const used = await prisma.quizAttempt.count({ where: { quizId: finished.quizId, enrollmentId: finished.enrollmentId } });
        const result = {
            ...storedResult(finished),
            attemptsUsed: used,
            attemptsLeft: attemptsLeft(settings.maxAttempts, used),
            certificate: outcome?.certificate ?? null,
        };
        return attemptView(finished, settings, { result });
    });
}

