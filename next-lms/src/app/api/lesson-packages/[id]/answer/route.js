import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { isProgressContentionError, isProgressDatabaseUnavailable } from '@/lib/server/db-retry';
import { progressUnavailableResponse } from '@/lib/question-bank/errors';
import { bookError, packageProgressJsonError } from '@/lib/books/errors';
import { completePackageSection, evaluatePackage, gradeQuizQuestions, learnerPackage, lockedProgress, packageProgressTransaction, withPackageProgressWrite } from '@/lib/lesson-packages/service';

/**
 * POST /api/lesson-packages/:id/answer { pageId, answers | answer }
 * Practice feedback on every attempt; only the FIRST answer to each question
 * counts for the score and completion (QA round 3 N1/N7), so retrying cannot
 * raise the score.
 */
export async function POST(request, { params }) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const rate = takeRateLimitToken({ key: `package-answer:${session.uid}`, windowMs: 60_000, maxAttempts: 30 });
        if (!rate.allowed) throw bookError('RATE_LIMITED', 'ส่งคำตอบบ่อยเกินไป กรุณารอสักครู่', 429);
        const { id } = await params;
        return await withPackageProgressWrite({ userId: session.uid, packageId: Number(id) }, async () => {
            const { item, enrollment } = await learnerPackage(Number(id), session);
            const parsed = await readJsonBody(request);
            if (parsed.response) return parsed.response;
            const { pageId } = parsed.data;
            if (typeof pageId !== 'number' || !Number.isSafeInteger(pageId)) throw bookError('INVALID_ANSWER', 'คำตอบไม่ถูกต้อง');
            const pages = item.pages; // the published version, with its answer key (server only)
            const page = pages.find((candidate) => Number(candidate.id) === pageId && candidate.type === 'quiz');
            if (!page) throw bookError('QUIZ_NOT_FOUND', 'ไม่พบหน้าคำถาม', 404);
            const answers = parsed.data.answers || (page.questions.length === 1 ? { [String(page.questions[0].id)]: parsed.data.answer } : null);
            if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw bookError('INVALID_ANSWER', 'คำตอบไม่ถูกต้อง');
            const results = gradeQuizQuestions(page.questions, answers);

            const outcome = await packageProgressTransaction(async (tx) => {
                const current = await lockedProgress(tx, session.uid, item.id);
                const state = { ...current.state, answers: { ...current.state.answers }, first: { ...current.state.first } };
                for (const result of results) {
                    const key = String(result.question.id);
                    state.answers[key] = result.answer;
                    if (state.first[key] === undefined) state.first[key] = result.correct;
                }
                const evaluation = evaluatePackage(pages, state);
                const completed = current.completed || evaluation.completed;
                await tx.lessonProgress.update({
                    where: { userId_packageId: { userId: session.uid, packageId: item.id } },
                    data: { quizAnswers: state, score: evaluation.score, completed },
                    select: { userId: true },
                });
                return { evaluation, completed };
            });
            const course = outcome.completed ? await completePackageSection({ userId: session.uid, packageId: item.id, enrollment, skipIfProjected: true }).catch((error) => {
                if (isProgressContentionError(error) || isProgressDatabaseUnavailable(error)) return null;
                throw error;
            }) : null;
            return Response.json({
                correct: results.every((result) => result.correct),
                feedback: results.map((result) => ({ questionId: Number(result.question.id), correct: result.correct, feedback: result.question.feedback || null })),
                score: outcome.evaluation.score,
                completed: outcome.completed,
                course: course?.course || null,
            });
        });
    } catch (error) {
        return progressUnavailableResponse(error, 'lesson-packages/answer') || packageProgressJsonError(error);
    }
}
