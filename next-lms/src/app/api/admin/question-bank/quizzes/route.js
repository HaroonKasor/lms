import { adminRoute, json } from '@/lib/question-bank/http';
import { createQuiz } from '@/lib/question-bank/service';

/** POST a bank-backed quiz for a course the caller manages. */
export async function POST(request) {
    return adminRoute(request, async (ctx, body) => json({ quiz: await createQuiz(ctx, body) }, 201), { write: true, body: true });
}
