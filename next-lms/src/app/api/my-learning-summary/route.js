import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { buildMyLearningSummary } from '@/lib/server/my-learning-summary';

function resolveSummaryCacheTtlMs() {
    const raw = Number(process.env.MY_LEARNING_SUMMARY_CACHE_TTL_MS || '');
    if (!Number.isFinite(raw) || raw <= 0) return 45 * 1000;
    return Math.max(30 * 1000, Math.min(60 * 1000, Math.floor(raw)));
}

export async function GET(request) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const courseQuery = String(searchParams.get('course') || '').trim();
        const summary = await buildMyLearningSummary({
            session,
            courseQuery,
            cacheTtlMs: resolveSummaryCacheTtlMs(),
        });

        // Not audited: this is the learner reading their own summary, on
        // every dashboard view; one audit row per read only flooded the log.
        // No compliance rule requires read audits (decision 2026-11-14,
        // docs/specs/phase2-learner.md). Chat-sourced reads in /api/chat are
        // still audited because they hand the data to the AI provider.
        return NextResponse.json(summary);
    } catch (err) {
        console.error('[my-learning-summary/GET] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
