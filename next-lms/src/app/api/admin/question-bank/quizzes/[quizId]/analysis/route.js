import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { quizAnalysis } from '@/lib/question-bank/service';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => json(await quizAnalysis(ctx, parseId((await params).quizId, 'quizId'))));
}
