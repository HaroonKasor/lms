import { adminRoute, json } from '@/lib/question-bank/http';
import { createBank, listBanks } from '@/lib/question-bank/service';
import { pageOf } from '@/lib/question-bank/http';

/** GET ?status=active|archived|all — banks the caller may manage. */
export async function GET(request) {
    return adminRoute(request, async (ctx, _body, url) => json(await listBanks(ctx, { status: url.searchParams.get('status') || 'active', q: url.searchParams.get('q') || '', ...pageOf(url) })));
}

/** POST {title, description?} */
export async function POST(request) {
    return adminRoute(request, async (ctx, body) => json({ bank: await createBank(ctx, body) }, 201), { write: true, body: true });
}
