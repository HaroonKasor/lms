import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { createCategory } from '@/lib/question-bank/service';

/** POST {name, sortOrder?} */
export async function POST(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ category: await createCategory(ctx, parseId((await params).bankId, 'bankId'), body) }, 201), { write: true, body: true });
}
