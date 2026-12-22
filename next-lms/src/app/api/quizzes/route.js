import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { attemptsLeft, canSubmitAttempt, GRACE_MS, legacyOptionId, normalizeLegacyChoices } from '@/lib/design-gaps/quiz';
import { effectiveSettings } from '@/lib/question-bank/attempts';
import { applyQuizResult } from '@/lib/server/quiz-completion';
import { findSectionEnrollment } from '@/lib/learning/section-progress';
import { codedError } from '@/lib/server/api-errors';

function toNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function toLegacyStatus(status) {
    const value = String(status || '').toLowerCase();
    if (value === 'published') return 'active';
    if (value === 'archived') return 'archived';
    return 'inactive';
}

/** Index of the first correct option (letter ids and index ids alike). */
function toQuestionAnswers(q) {
    const { options, correct } = normalizeLegacyChoices(q.choicesJson, q.correct_answer_ids);
    const index = correct.length ? options.findIndex((option) => option.id === correct[0]) : -1;
    return index >= 0 ? index : 0;
}

/** One legacy answer (index, option id, or a list for multiple choice) graded against the normalised key. */
function isLegacyAnswerCorrect(q, provided) {
    if (provided === undefined || provided === null) return false;
    const { options, correct } = normalizeLegacyChoices(q.choicesJson, q.correct_answer_ids);
    if (!correct.length) return false;
    const given = (Array.isArray(provided) ? provided : [provided]).map((value) => legacyOptionId(options, value));
    if (given.some((id) => id === null)) return false;
    if (q.question_type === 'multiple_choice') {
        const unique = new Set(given);
        return unique.size === correct.length && correct.every((id) => unique.has(id));
    }
    return given.length === 1 && correct.includes(given[0]);
}

function toLegacyQuestions(questions = [], { includeAnswers = true } = {}) {
    return questions.map((q) => {
        const base = {
            id: q.id,
            question: q.questionText,
            options: Array.isArray(q.choicesJson) ? q.choicesJson : [],
        };
        return includeAnswers ? { ...base, correctAnswer: toQuestionAnswers(q) } : base;
    });
}

function hasStaffAccess(session) {
    return Boolean(session?.isAdmin) || String(session?.role || '').toLowerCase() === 'instructor';
}

// Learners may only touch quizzes of courses they are actively enrolled in.
const INACTIVE_ENROLLMENT_STATUSES = ['cancelled', 'dropped'];
const QUIZ_ACCESS_MESSAGES = {
    NOT_ENROLLED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อนทำแบบทดสอบ',
    NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
    PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
    LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
    LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
};

function toLegacyQuizSummary(quiz) {
    return {
        id: quiz.id,
        title: quiz.title,
        description: '',
        passingScore: toNumber(quiz.passingScore, 70),
        timeLimit: quiz.timeLimitMin || 0,
        maxAttempts: quiz.maxAttempts,
        status: toLegacyStatus(quiz.status),
    };
}

/** A quiz with draw rules or fixed bank questions (phase4-question-bank.md). */
function isBankBacked(quiz) {
    return Number(quiz?._count?.drawRules || 0) > 0 || Number(quiz?._count?.fixedQuestions || 0) > 0;
}

function toLegacyQuizDetail(quiz, { includeAnswers = true } = {}) {
    if (isBankBacked(quiz)) {
        // Bank quizzes hand out questions only through an attempt
        // (POST /api/quizzes/:id/attempts), never on this read.
        return {
            ...toLegacyQuizSummary(quiz),
            courseId: quiz.courseId,
            sectionId: quiz.sectionId,
            source: 'bank',
            questionCount: Number(quiz._count.fixedQuestions || 0) + (quiz.drawRules || []).reduce((sum, rule) => sum + Number(rule.count || 0), 0),
            shuffleQuestions: Boolean(quiz.shuffleQuestions),
            shuffleOptions: Boolean(quiz.shuffleOptions),
            reviewMode: quiz.reviewMode || 'score',
            questions: [],
            attempts: quiz.quiz_attempts || [],
        };
    }
    return {
        ...toLegacyQuizSummary(quiz),
        courseId: quiz.courseId,
        sectionId: quiz.sectionId,
        source: 'legacy',
        questions: toLegacyQuestions(quiz.questions || [], { includeAnswers }),
        attempts: quiz.quiz_attempts || [],
    };
}

const BANK_SHAPE_INCLUDE = {
    drawRules: { select: { count: true } },
    _count: { select: { drawRules: true, fixedQuestions: true } },
};

/**
 * GET - Get quizzes for a course, or a specific quiz
 */
export async function GET(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const staff = hasStaffAccess(session);

        const { searchParams } = new URL(request.url);
        const courseId = searchParams.get('courseId');
        const quizId = searchParams.get('id');

        if (quizId) {
            const parsedQuizId = parseInt(quizId, 10);
            if (!Number.isInteger(parsedQuizId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
            const quiz = await prisma.quiz.findUnique({
                where: { id: parsedQuizId },
                include: {
                    questions: { orderBy: { orderNo: 'asc' } },
                    quiz_attempts: true,
                    ...BANK_SHAPE_INCLUDE,
                },
            });
            if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
            if (staff) return NextResponse.json(toLegacyQuizDetail(quiz));

            const enrollment = await prisma.enrollment.findFirst({
                where: {
                    userId: session.uid,
                    courseId: quiz.courseId,
                    status: { notIn: INACTIVE_ENROLLMENT_STATUSES },
                },
                select: { id: true, cohorts: { select: { examConfig: true } } },
            });
            if (!enrollment) return NextResponse.json({ error: 'Enrollment required' }, { status: 403 });
            const settings = effectiveSettings(quiz, enrollment.cohorts?.examConfig);
            const open = await prisma.quizAttempt.findFirst({
                where: { quizId: quiz.id, enrollmentId: enrollment.id, submittedAt: null, questions: { some: {} } },
                select: { id: true, expiresAt: true },
                orderBy: { id: 'desc' },
            });
            const openUsable = open && (!open.expiresAt || new Date(open.expiresAt).getTime() + GRACE_MS > Date.now());

            const ownAttempts = (quiz.quiz_attempts || [])
                .filter((a) => a.enrollmentId === enrollment.id)
                .map((a) => ({
                    id: a.id,
                    attemptNo: a.attemptNo,
                    score: a.score,
                    passed: a.passed,
                    submittedAt: a.submittedAt,
                    startedAt: a.startedAt,
                    timedOut: a.timedOut,
                }));
            const used = ownAttempts.length;
            return NextResponse.json({
                ...toLegacyQuizDetail({ ...quiz, quiz_attempts: [] }, { includeAnswers: false }),
                // The limits this learner actually gets (an EXAM round's examConfig overrides the quiz).
                passingScore: settings.passingScore,
                timeLimit: settings.timeLimitMin || 0,
                maxAttempts: settings.maxAttempts,
                reviewMode: settings.reviewMode,
                attemptsUsed: used,
                attemptsLeft: attemptsLeft(settings.maxAttempts, used),
                openAttempt: openUsable ? { id: Number(open.id), expiresAt: open.expiresAt ?? null } : null,
                attempts: ownAttempts,
            });
        }

        if (!courseId) return NextResponse.json({ error: 'courseId required' }, { status: 400 });

        if (!staff) {
            const enrollment = await prisma.enrollment.findFirst({
                where: {
                    userId: session.uid,
                    courseId: parseInt(courseId, 10),
                    status: { notIn: INACTIVE_ENROLLMENT_STATUSES },
                },
                select: { id: true },
            });
            if (!enrollment) return NextResponse.json({ error: 'Enrollment required' }, { status: 403 });
        }

        const quizzes = await prisma.quiz.findMany({
            where: { courseId: parseInt(courseId, 10), status: 'published' },
            orderBy: { id: 'desc' },
        });

        return NextResponse.json(quizzes.map(toLegacyQuizSummary));
    } catch (err) {
        console.error('[quizzes/GET] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/**
 * POST - Submit quiz answers OR create a new quiz
 */
export async function POST(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        // If it has `questions` array, it's a quiz creation
        if (body.questions) {
            if (!session.isAdmin) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }

            const courseId = parseInt(body.courseId, 10);
            if (!courseId) {
                return NextResponse.json({ error: 'courseId required' }, { status: 400 });
            }

            const sectionId = body.sectionId ? parseInt(body.sectionId, 10) : null;
            const questions = Array.isArray(body.questions) ? body.questions : [];
            if (!questions.length) {
                return NextResponse.json({ error: 'questions required' }, { status: 400 });
            }

            const course = await prisma.course.findFirst({
                where: { id: courseId, organization_id: organizationId },
                select: { id: true },
            });
            if (!course) {
                return NextResponse.json({ error: 'Course not found' }, { status: 404 });
            }

            let resolvedSectionId = sectionId;
            if (!resolvedSectionId) {
                const firstSection = await prisma.section.findFirst({
                    where: { courseId },
                    orderBy: { orderNo: 'asc' },
                    select: { id: true },
                });
                resolvedSectionId = firstSection?.id || null;
            }
            if (!resolvedSectionId) {
                return NextResponse.json({ error: 'sectionId required (course has no sections)' }, { status: 400 });
            }

            const parsedTimeLimit = toNumber(body.timeLimit, 0);
            const quiz = await prisma.quiz.create({
                data: {
                    courseId,
                    sectionId: resolvedSectionId,
                    title: body.title || 'Quiz',
                    passingScore: toNumber(body.passingScore, 60),
                    timeLimitMin: parsedTimeLimit > 0 ? parsedTimeLimit : null,
                    maxAttempts: Number.isInteger(Number(body.maxAttempts)) && Number(body.maxAttempts) > 0
                        ? Number(body.maxAttempts)
                        : null,
                    status: 'published',
                    questions: {
                        create: questions.map((q, index) => ({
                            questionText: String(q.question || '').trim() || `Question ${index + 1}`,
                            question_type: 'single_choice',
                            choicesJson: Array.isArray(q.options) ? q.options : [],
                            correct_answer_ids: [String(toNumber(q.correctAnswer, 0))],
                            orderNo: index + 1,
                        })),
                    },
                },
                include: {
                    questions: { orderBy: { orderNo: 'asc' } },
                    quiz_attempts: true,
                },
            });
            return NextResponse.json({ success: true, quiz: toLegacyQuizDetail(quiz) });
        }

        // Otherwise, it's an answer submission
        const { quizId, answers } = body;
        if (!quizId || !answers) {
            return NextResponse.json({ error: 'quizId and answers required' }, { status: 400 });
        }

        const numericUserId = session.uid;

        const quiz = await prisma.quiz.findUnique({
            where: { id: parseInt(quizId, 10) },
            include: {
                questions: { orderBy: { orderNo: 'asc' } },
                course: { select: { id: true, hasCertificate: true, certificateMode: true, title: true, organization_id: true } },
                _count: { select: { drawRules: true, fixedQuestions: true } },
            },
        });
        if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
        if (isBankBacked(quiz)) {
            return NextResponse.json({
                error: { code: 'ATTEMPT_FLOW_REQUIRED', message: 'แบบทดสอบนี้ต้องเริ่มทำผ่าน POST /api/quizzes/:id/attempts' },
            }, { status: 409 });
        }

        const enrollment = await prisma.enrollment.findFirst({
            where: {
                userId: numericUserId,
                courseId: quiz.courseId,
                organization_id: quiz.course.organization_id,
            },
            select: { id: true, status: true, completedAt: true, cohorts: { select: { examConfig: true } } },
        });
        if (!enrollment || INACTIVE_ENROLLMENT_STATUSES.includes(String(enrollment.status || '').toLowerCase())) {
            return NextResponse.json({ error: 'Enrollment required' }, { status: 403 });
        }
        // Security review M5: the player's access rule (approval, learning window).
        const access = await findSectionEnrollment({ userId: numericUserId, courseId: quiz.courseId });
        if (!access.allowed) {
            return codedError(403, access.reason in QUIZ_ACCESS_MESSAGES ? access.reason : 'NOT_ACTIVE', QUIZ_ACCESS_MESSAGES[access.reason] || QUIZ_ACCESS_MESSAGES.NOT_ACTIVE);
        }
        const settings = effectiveSettings(quiz, enrollment.cohorts?.examConfig);

        const questions = quiz.questions || [];
        
        // ถ้าไม่มีคำถาม ไม่ให้ส่งผลได้ (ทั้งมี quiz แต่เป็น empty หรือ section นั้นไม่ควรมี quiz)
        if (questions.length === 0) {
            return NextResponse.json({ 
                error: 'This quiz has no questions. Cannot submit empty quiz.',
                code: 'EMPTY_QUIZ'
            }, { status: 400 });
        }

        const answerMap = Array.isArray(answers) ? answers : answers || {};
        let correct = 0;

        questions.forEach((q, i) => {
            const provided = answerMap[i] ?? answerMap[String(i)];
            if (isLegacyAnswerCorrect(q, provided)) correct += 1;
        });

        const score = Math.round((correct / questions.length) * 100);
        const passed = score >= settings.passingScore;
        const maxAttempt = await prisma.quizAttempt.aggregate({
            where: { quizId: quiz.id, enrollmentId: enrollment.id },
            _max: { attemptNo: true },
            _count: { _all: true },
        });
        const attemptsUsed = Number(maxAttempt?._count?._all || 0);
        if (!canSubmitAttempt(settings.maxAttempts, attemptsUsed)) {
            return NextResponse.json({ error: 'Attempts exhausted', code: 'ATTEMPTS_EXHAUSTED' }, { status: 409 });
        }
        // A client-sent startedAt is ignored (the server clock wins). This legacy
        // one-shot submit cannot enforce a time limit; the attempt flow
        // (POST /api/quizzes/:id/attempts) does, with a server-side expiresAt.
        const startedAt = new Date();
        const timedOut = false;
        const nextAttemptNo = (maxAttempt?._max?.attemptNo || 0) + 1;

        const attempt = await prisma.quizAttempt.create({
            data: {
                quizId: quiz.id,
                enrollmentId: enrollment.id,
                course_id: quiz.courseId,
                attemptNo: nextAttemptNo,
                score,
                passed,
                answersJson: answers,
                submittedAt: new Date(),
                startedAt,
                timedOut,
            },
        });

        if (timedOut) {
            return NextResponse.json({
                error: 'Quiz time limit exceeded',
                code: 'TIME_LIMIT_EXCEEDED',
                attempt: {
                    id: attempt.id,
                    timedOut: true,
                    attemptsUsed: attemptsUsed + 1,
                    attemptsLeft: attemptsLeft(settings.maxAttempts, attemptsUsed + 1),
                },
            }, { status: 409 });
        }

        const certificateState = await applyQuizResult({ quiz, enrollment, userId: numericUserId, passed });

        return NextResponse.json({
            success: true,
            attempt: {
                id: attempt.id,
                score,
                passed,
                total: questions.length,
                correct,
                timedOut,
                attemptsUsed: attemptsUsed + 1,
                attemptsLeft: attemptsLeft(settings.maxAttempts, attemptsUsed + 1),
                certificate: certificateState,
            },
        });
    } catch (err) {
        console.error('[quizzes/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
