import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { archiveQuestion, getQuestion, updateQuestion } from '@/lib/question-bank/service';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => json(await getQuestion(ctx, parseId((await params).questionId, 'questionId'))));
}

/** PATCH any writable field; content changes bump version. */
export async function PATCH(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ question: await updateQuestion(ctx, parseId((await params).questionId, 'questionId'), body) }), { write: true, body: true });
}

/** DELETE archives the question. */
export async function DELETE(request, { params }) {
    return adminRoute(request, async (ctx) => json({ question: await archiveQuestion(ctx, parseId((await params).questionId, 'questionId')) }), { write: true });
}
