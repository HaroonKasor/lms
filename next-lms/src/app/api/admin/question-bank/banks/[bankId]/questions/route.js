import { adminRoute, json, pageOf } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { createQuestion, listQuestions } from '@/lib/question-bank/service';

/** GET ?categoryId&type&difficulty&status&tag&q&page&pageSize — no answer keys in the list. */
export async function GET(request, { params }) {
    return adminRoute(request, async (ctx, _body, url) => {
        const bankId = parseId((await params).bankId, 'bankId');
        const categoryId = url.searchParams.get('categoryId');
        return json(await listQuestions(ctx, bankId, {
            ...pageOf(url),
            categoryId: categoryId ? parseId(categoryId, 'categoryId') : null,
            type: url.searchParams.get('type') || null,
            difficulty: url.searchParams.get('difficulty') || null,
            status: url.searchParams.get('status') || 'active',
            tag: url.searchParams.get('tag') || null,
            q: url.searchParams.get('q') || null,
        }));
    });
}

/** POST a question (phase4-question-bank.md §3 payloads). */
export async function POST(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ question: await createQuestion(ctx, parseId((await params).bankId, 'bankId'), body) }, 201), { write: true, body: true });
}
