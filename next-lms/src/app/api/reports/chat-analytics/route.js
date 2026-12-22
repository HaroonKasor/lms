import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { buildChatAnalytics } from '@/lib/server/chat-analytics';
import { withoutReportIdentity } from '@/lib/reports/privacy';

function toPositiveInt(value, fallback = 4) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    const int = Math.floor(n);
    return int > 0 ? int : fallback;
}

export async function GET(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const organizationId = Number(session?.organizationId || 0);
        const { searchParams } = new URL(request.url);
        const weeks = toPositiveInt(searchParams.get('weeks'), 4);
        const result = await buildChatAnalytics({ organizationId, weeks });
        return NextResponse.json(withoutReportIdentity({ ...result, items: [result], total: 1, page: 1, pageSize: 1 }));
    } catch (err) {
        console.error('[reports/chat-analytics][GET] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
