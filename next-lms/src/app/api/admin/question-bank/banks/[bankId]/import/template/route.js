import { adminRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { findBank } from '@/lib/question-bank/service';
import { importTemplateCsv } from '@/lib/question-bank/csv';

export async function GET(request, { params }) {
    return adminRoute(request, async (ctx) => {
        await findBank(ctx, parseId((await params).bankId, 'bankId'));
        return new Response(importTemplateCsv(), {
            headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="question-bank-template.csv"', 'Cache-Control': 'no-store' },
        });
    });
}
