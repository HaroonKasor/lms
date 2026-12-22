import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { getBank, updateBank } from '@/lib/question-bank/service';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => json(await getBank(ctx, parseId((await params).bankId, 'bankId'))));
}

/** PATCH {title?, description?, status?} */
export async function PATCH(request, { params }) {
    return adminRoute(request, async (ctx, body) => json({ bank: await updateBank(ctx, parseId((await params).bankId, 'bankId'), body) }), { write: true, body: true });
}

/** DELETE archives the bank. */
export async function DELETE(request, { params }) {
    return adminRoute(request, async (ctx) => json({ bank: await updateBank(ctx, parseId((await params).bankId, 'bankId'), { status: 'archived' }) }), { write: true });
}
