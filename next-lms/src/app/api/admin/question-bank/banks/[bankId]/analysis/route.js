import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { bankAnalysis } from '@/lib/question-bank/service';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => json(await bankAnalysis(ctx, parseId((await params).bankId, 'bankId'))));
}
