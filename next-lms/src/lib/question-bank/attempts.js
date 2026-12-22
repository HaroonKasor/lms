// Learner attempt flow (phase4-question-bank.md §6). Questions are drawn and
// frozen into quiz_attempt_questions when the attempt starts; grading only
// ever reads that snapshot, so bank edits never change a running or finished
// attempt. Answer keys never leave this module before submit.
import crypto from 'node:crypto';
import prisma from '@/lib/prisma';
import { attemptsLeft, GRACE_MS } from '@/lib/design-gaps/quiz';
import { applyQuizResult } from '@/lib/server/quiz-completion';
import { findSectionEnrollment } from '@/lib/learning/section-progress';
import { qbError } from './errors';
import { dbJson } from './db-json';
import { cleanResponse, createRng, drawQuestions, gradeQuestion, learnerQuestionView, legacyToBankShape, scoreOf, snapshotQuestion } from './engine';

const ACTIVE_ENROLLMENT = ['enrolled', 'in_progress', 'completed'];
const MAX_POOL = 2000;
const MAX_ANSWERS = 200;
const BANK_CONTENT_SELECT = { id: true, type: true, stem: true, mediaUrl: true, options: true, answerKey: true, explanation: true, points: true, exclusionGroup: true, version: true };

const QUIZ_SELECT = {
    id: true, courseId: true, sectionId: true, title: true, status: true, passingScore: true, timeLimitMin: true, maxAttempts: true,
    shuffleQuestions: true, shuffleOptions: true, reviewMode: true,
    course: { select: { id: true, hasCertificate: true, certificateMode: true, title: true, organization_id: true } },
    drawRules: { select: { bankId: true, categoryId: true, difficulty: true, count: true }, orderBy: { orderNo: 'asc' } },
    fixedQuestions: { select: { orderNo: true, bankQuestion: { select: { ...BANK_CONTENT_SELECT, status: true, bank: { select: { status: true } } } } }, orderBy: { orderNo: 'asc' } },
};

const ATTEMPT_SELECT = {
    id: true, quizId: true, enrollmentId: true, attemptNo: true, score: true, passed: true, submittedAt: true, startedAt: true, expiresAt: true, timedOut: true,
    enrollments: { select: { userId: true, status: true, completedAt: true, id: true, cohorts: { select: { examConfig: true } } } },
    questions: {
        select: { id: true, seq: true, type: true, stem: true, mediaUrl: true, options: true, answerKey: true, explanation: true, points: true, response: true, isCorrect: true, pointsAwarded: true },
        orderBy: { seq: 'asc' },
    },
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

async function loadQuiz(quizId) {
    const quiz = await prisma.quiz.findFirst({ where: { id: quizId, status: 'published' }, select: QUIZ_SELECT });
    if (!quiz) throw qbError('QUIZ_NOT_FOUND', 'ไม่พบแบบทดสอบ');
    return quiz;
}

// The player's access messages (phase2-learner.md "Access").
const ACCESS_MESSAGES = {
    NOT_ENROLLED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อนทำแบบทดสอบ',
    NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
    PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
    LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
    LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
};

async function loadEnrollment(session, quiz) {
    // Security review M5: starting an attempt follows the same access rule as
    // the player (approval, learning window), not just the enrolment status.
    const access = await findSectionEnrollment({ userId: session.uid, courseId: quiz.courseId });
    if (!access.allowed) {
        if (access.reason === 'NOT_ENROLLED') throw qbError('ENROLLMENT_REQUIRED', ACCESS_MESSAGES.NOT_ENROLLED);
        throw qbError(access.reason in ACCESS_MESSAGES ? access.reason : 'FORBIDDEN', ACCESS_MESSAGES[access.reason] || ACCESS_MESSAGES.NOT_ACTIVE, null, 403);
    }
    const enrollment = await prisma.enrollment.findFirst({
        where: { userId: session.uid, courseId: quiz.courseId, organization_id: quiz.course.organization_id, status: { in: ACTIVE_ENROLLMENT } },
        select: { id: true, status: true, completedAt: true, cohorts: { select: { examConfig: true } } },
    });
    if (!enrollment) throw qbError('ENROLLMENT_REQUIRED', 'ต้องลงทะเบียนหลักสูตรนี้ก่อนทำแบบทดสอบ');
    return enrollment;
}

async function loadOwnAttempt(session, attemptId) {
    const attempt = await prisma.quizAttempt.findFirst({ where: { id: attemptId, enrollments: { userId: session.uid } }, select: ATTEMPT_SELECT });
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

/** POST /api/quizzes/:id/attempts — start, or resume the caller's open attempt. */
export async function startAttempt(session, quizId, { seed = crypto.randomBytes(4).readUInt32LE(0), now = new Date() } = {}) {
    const quiz = await loadQuiz(quizId);
    const enrollment = await loadEnrollment(session, quiz);
    const settings = effectiveSettings(quiz, enrollment.cohorts?.examConfig);

    const open = await prisma.quizAttempt.findFirst({ where: { quizId, enrollmentId: enrollment.id, submittedAt: null, questions: { some: {} } }, select: { id: true }, orderBy: { id: 'desc' } });
    if (open) {
        const attempt = await loadOwnAttempt(session, open.id);
        if (!isPastDeadline(attempt, now)) return { created: false, attempt: attemptView(attempt, settings) };
        await finalizeAttempt(session, attempt, quiz, settings, now);
    }

    const used = await prisma.quizAttempt.aggregate({ where: { quizId, enrollmentId: enrollment.id }, _max: { attemptNo: true }, _count: { _all: true } });
    if (settings.maxAttempts !== null && Number(used._count._all) >= settings.maxAttempts) {
        throw qbError('ATTEMPTS_EXHAUSTED', 'ทำแบบทดสอบครบจำนวนครั้งที่กำหนดแล้ว');
    }

    const pools = await loadQuestionPools(quiz);
    if (pools.fixed.length === 0 && pools.rules.length === 0) throw qbError('EMPTY_QUIZ', 'แบบทดสอบนี้ยังไม่มีคำถาม', null, 400);
    const rng = createRng(seed);
    const drawn = drawQuestions({ fixed: pools.fixed, rules: pools.rules, rng, shuffleQuestions: settings.shuffleQuestions });
    if (drawn.length === 0) throw qbError('EMPTY_QUIZ', 'แบบทดสอบนี้ยังไม่มีคำถาม', null, 400);

    const expiresAt = settings.timeLimitMin ? new Date(now.getTime() + settings.timeLimitMin * 60_000) : null;
    let attemptId;
    try {
        attemptId = await prisma.$transaction(async (tx) => {
            const created = await tx.quizAttempt.create({
                data: { quizId, enrollmentId: enrollment.id, course_id: quiz.courseId, attemptNo: Number(used._max.attemptNo || 0) + 1, startedAt: now, expiresAt, passed: false },
                select: { id: true },
            });
            await tx.quizAttemptQuestion.createMany({
                data: drawn.map((question, index) => {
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
                }),
            });
            const bankIds = drawn.filter((question) => !question.legacyQuestionId).map((question) => question.id);
            if (bankIds.length) await tx.bankQuestion.updateMany({ where: { id: { in: bankIds } }, data: { usageCount: { increment: 1 } } });
            return created.id;
        });
    } catch (error) {
        // A parallel start won the attempt number: hand back its attempt.
        if (error?.code === 'P2002') {
            const winner = await prisma.quizAttempt.findFirst({ where: { quizId, enrollmentId: enrollment.id, submittedAt: null }, select: { id: true }, orderBy: { id: 'desc' } });
            if (winner) return { created: false, attempt: attemptView(await loadOwnAttempt(session, winner.id), settings) };
        }
        throw error;
    }
    return { created: true, attempt: attemptView(await loadOwnAttempt(session, attemptId), settings) };
}

async function settingsForAttempt(attempt) {
    const quiz = await prisma.quiz.findFirst({ where: { id: attempt.quizId }, select: QUIZ_SELECT });
    if (!quiz) throw qbError('ATTEMPT_NOT_FOUND', 'ไม่พบการทำแบบทดสอบนี้');
    return { quiz, settings: effectiveSettings(quiz, attempt.enrollments?.cohorts?.examConfig) };
}

/** GET /api/quizzes/attempts/:attemptId */
export async function getAttempt(session, attemptId, { now = new Date() } = {}) {
    let attempt = await loadOwnAttempt(session, attemptId);
    const { quiz, settings } = await settingsForAttempt(attempt);
    if (!attempt.submittedAt && isPastDeadline(attempt, now)) {
        await finalizeAttempt(session, attempt, quiz, settings, now);
        attempt = await loadOwnAttempt(session, attemptId);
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

async function writeAnswers(updates, now) {
    if (!updates.length) return;
    await prisma.$transaction(updates.map(({ row, response }) => prisma.quizAttemptQuestion.update({
        where: { id: row.id },
        data: { response: dbJson(response), answeredAt: now },
    })));
}

/** PUT /api/quizzes/attempts/:attemptId/answers (autosave). */
export async function saveAnswers(session, attemptId, answers, { now = new Date() } = {}) {
    const attempt = await loadOwnAttempt(session, attemptId);
    if (attempt.submittedAt) throw qbError('ATTEMPT_SUBMITTED', 'ส่งคำตอบชุดนี้ไปแล้ว');
    if (isPastDeadline(attempt, now)) {
        const { quiz, settings } = await settingsForAttempt(attempt);
        await finalizeAttempt(session, attempt, quiz, settings, now);
        throw qbError('ATTEMPT_EXPIRED', 'หมดเวลาทำแบบทดสอบแล้ว ระบบส่งคำตอบที่บันทึกไว้ให้แล้ว');
    }
    const updates = parseAnswers(attempt, answers);
    await writeAnswers(updates, now);
    return { saved: updates.length };
}

async function finalizeAttempt(session, attempt, quiz, settings, now) {
    const fresh = await prisma.quizAttempt.findFirst({ where: { id: attempt.id }, select: ATTEMPT_SELECT });
    const graded = fresh.questions.map((row) => ({ ...row, ...gradeQuestion(row, row.response) }));
    const totals = scoreOf(graded);
    const passed = totals.score >= settings.passingScore;
    const timedOut = isPastDeadline(fresh, now);
    const claimed = await prisma.$transaction(async (tx) => {
        const claim = await tx.quizAttempt.updateMany({ where: { id: fresh.id, submittedAt: null }, data: { submittedAt: now, score: totals.score, passed, timedOut } });
        if (claim.count !== 1) return false;
        for (const row of graded) {
            await tx.quizAttemptQuestion.update({ where: { id: row.id }, data: { isCorrect: row.isCorrect, pointsAwarded: row.pointsAwarded } });
        }
        await tx.quizAttempt.update({ where: { id: fresh.id }, data: { answersJson: graded.map((row) => ({ seq: row.seq, response: row.response ?? null })) } });
        return true;
    });
    if (!claimed) return null;
    const enrollment = fresh.enrollments;
    const certificate = await applyQuizResult({ quiz, enrollment, userId: session.uid, passed });
    return { totals, passed, timedOut, certificate };
}

/** POST /api/quizzes/attempts/:attemptId/submit — grades once; repeats return the stored result. */
export async function submitAttempt(session, attemptId, answers, { now = new Date() } = {}) {
    const attempt = await loadOwnAttempt(session, attemptId);
    const { quiz, settings } = await settingsForAttempt(attempt);
    let outcome = null;
    if (!attempt.submittedAt) {
        // Answers sent after the deadline (+ grace) are ignored; what was saved counts.
        if (!isPastDeadline(attempt, now)) await writeAnswers(parseAnswers(attempt, answers), now);
        outcome = await finalizeAttempt(session, attempt, quiz, settings, now);
    }
    const finished = await loadOwnAttempt(session, attemptId);
    const used = await prisma.quizAttempt.count({ where: { quizId: finished.quizId, enrollmentId: finished.enrollmentId } });
    const result = {
        ...storedResult(finished),
        attemptsUsed: used,
        attemptsLeft: attemptsLeft(settings.maxAttempts, used),
        certificate: outcome?.certificate ?? null,
    };
    return attemptView(finished, settings, { result });
}

