import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { archiveQuiz, getQuiz, updateQuiz } from '@/lib/question-bank/service';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => json({ quiz: await getQuiz(ctx, parseId((await params).quizId, 'quizId')) }));
}

export async function PATCH(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ quiz: await updateQuiz(ctx, parseId((await params).quizId, 'quizId'), body) }), { write: true, body: true });
}

export async function DELETE(request, { params }) {
    return adminRoute(request, async (ctx) => json({ quiz: await archiveQuiz(ctx, parseId((await params).quizId, 'quizId')) }), { write: true });
}
