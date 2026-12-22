import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { setQuizRules } from '@/lib/question-bank/service';

/** PUT {fixedQuestionIds, rules, shuffleQuestions?, shuffleOptions?, reviewMode?} — locked after the first attempt. */
export async function PUT(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ quiz: await setQuizRules(ctx, parseId((await params).quizId, 'quizId'), body) }), { write: true, body: true });
}
