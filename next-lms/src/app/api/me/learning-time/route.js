import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { MAX_DAYS, readLearningTime } from '@/lib/server/learning-time';

/**
 * GET /api/me/learning-time?days=7 — the caller's learning minutes per
 * Asia/Bangkok day, oldest first. Source and accuracy:
 * docs/specs/phase2-learner.md (media playback only).
 */
export async function GET(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const parsed = parsePositiveInt(new URL(request.url).searchParams.get('days'), { fallback: 7, min: 1, max: MAX_DAYS, field: 'days' });
    if (parsed.error) return codedError(400, 'INVALID_DAYS', `จำนวนวันต้องเป็น 1–${MAX_DAYS}`, 'days');
    try {
        const result = await readLearningTime(prisma, { userId: session.uid, days: parsed.value });
        return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('[me/learning-time] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
