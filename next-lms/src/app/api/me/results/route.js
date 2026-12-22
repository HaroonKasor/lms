import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { buildMyResults } from '@/lib/server/my-results';

/**
 * GET /api/me/results — the caller's per-course status, progress, score,
 * study minutes and completion date in one call (L5.2).
 * Contract: docs/specs/phase2-learner.md.
 */
export async function GET(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    try {
        const organizationId = await ensureDefaultOrganization();
        const result = await buildMyResults(prisma, { userId: session.uid, organizationId });
        return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('[me/results] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
