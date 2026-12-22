import { adminRoute, json } from '@/lib/question-bank/http';
import { listExamSets } from '@/lib/question-bank/service';
import { pageOf } from '@/lib/question-bank/http';

/** GET bank-backed quizzes the caller may bind as an exam set (4b item 4). */
export async function GET(request) {
    return adminRoute(request, async (ctx, _body, url) => json(await listExamSets(ctx, pageOf(url))));
}
