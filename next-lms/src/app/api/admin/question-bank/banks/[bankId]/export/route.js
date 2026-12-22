import { adminRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { exportQuestions } from '@/lib/question-bank/import';

/** GET the bank's active questions as import-compatible CSV (includes answer keys: owner/admin only). */
export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => {
        const bankId = parseId((await params).bankId, 'bankId');
        const { csv } = await exportQuestions(ctx, bankId);
        return new Response(csv, {
            headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="question-bank-${bankId}.csv"`, 'Cache-Control': 'no-store' },
        });
    });
}
