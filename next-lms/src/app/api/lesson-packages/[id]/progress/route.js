import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { isSameOriginRequest } from '@/lib/server/qr-enroll';
import { isProgressContentionError, isProgressDatabaseUnavailable } from '@/lib/server/db-retry';
import { progressUnavailableResponse } from '@/lib/question-bank/errors';
import { bookError, packageProgressJsonError } from '@/lib/books/errors';
import { completePackageSection, creditBeacon, evaluatePackage, learnerPackage, learnerProgressView, lockedProgress, packageProgressTransaction, withPackageProgressWrite } from '@/lib/lesson-packages/service';

const BODY_KEYS = new Set(['currentPage', 'watchedDelta', 'completed']);

async function saveProgress(request, params, { beacon }) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    // sendBeacon cannot set headers, so the beacon path is same-origin only.
    if (beacon && !isSameOriginRequest(request)) throw bookError('CROSS_SITE_REQUEST', 'คำขอนี้ต้องมาจากหน้าเว็บของระบบ', 403);
    const rate = takeRateLimitToken({ key: `package-progress:${session.uid}`, windowMs: 60_000, maxAttempts: 30 });
    if (!rate.allowed) throw bookError('RATE_LIMITED', 'บันทึกความคืบหน้าบ่อยเกินไป กรุณารอสักครู่', 429);
    const { id } = await params;
    return withPackageProgressWrite({ userId: session.uid, packageId: Number(id) }, async () => {
        const { item, enrollment } = await learnerPackage(Number(id), session);
        // navigator.sendBeacon(url, string) sends text/plain; a Blob may be JSON.
        const contentType = String(request.headers.get('content-type') || '').toLowerCase();
        if (beacon && !/^(?:text\/plain|application\/json)\b/.test(contentType)) throw bookError('INVALID_PROGRESS', 'ข้อมูลความคืบหน้าไม่ถูกต้อง', 415);
        const parsed = await readJsonBody(request, { enforceJsonContentType: !beacon, maxBytes: 4096 });
        if (parsed.response) return parsed.response;
        const body = parsed.data;
        for (const key of Object.keys(body)) if (!BODY_KEYS.has(key)) throw bookError('INVALID_PROGRESS', 'ข้อมูลความคืบหน้าไม่ถูกต้อง');
        const { currentPage, watchedDelta } = body;
        if (typeof currentPage !== 'number' || !Number.isInteger(currentPage) || currentPage < 1 || currentPage > item.pages.length) throw bookError('INVALID_PROGRESS', 'ข้อมูลความคืบหน้าไม่ถูกต้อง');
        if (watchedDelta !== undefined && (typeof watchedDelta !== 'number' || !Number.isFinite(watchedDelta) || watchedDelta < 0 || watchedDelta > 3600)) throw bookError('INVALID_PROGRESS', 'ข้อมูลความคืบหน้าไม่ถูกต้อง');
        if (body.completed !== undefined && typeof body.completed !== 'boolean') throw bookError('INVALID_PROGRESS', 'ข้อมูลความคืบหน้าไม่ถูกต้อง');

        const pages = item.pages; // the published version, with its answer key (server only)
        const result = await packageProgressTransaction(async (tx) => {
            const current = await lockedProgress(tx, session.uid, item.id);
            const { state } = creditBeacon({ state: current.state, pages, previousPageNo: current.currentPage, watchedDelta, now: new Date() });
            const evaluation = evaluatePackage(pages, state);
            const completed = current.completed || evaluation.completed;
            const row = await tx.lessonProgress.update({
                where: { userId_packageId: { userId: session.uid, packageId: item.id } },
                data: { currentPage, completed, quizAnswers: state },
                select: { currentPage: true, completed: true, quizAnswers: true, updatedAt: true },
            });
            return { row, completed };
        });
        const course = result.completed ? await completePackageSection({ userId: session.uid, packageId: item.id, enrollment, skipIfProjected: true }).catch((error) => {
            if (isProgressContentionError(error) || isProgressDatabaseUnavailable(error)) return null;
            throw error;
        }) : null;
        return Response.json({ progress: learnerProgressView(pages, result.row), course: course?.course || null });
    });
}

/**
 * PUT /api/lesson-packages/:id/progress { currentPage, watchedDelta?, completed? }
 * A reading beacon. The server credits the time since the previous beacon to
 * the page the learner was on and decides completion itself; `completed` is
 * accepted for old clients and ignored (QA round 3 N1). `fetch(..., { keepalive: true })`
 * works with PUT as well.
 */
export async function PUT(request, { params }) {
    try {
        return await saveProgress(request, params, { beacon: false });
    } catch (error) {
        return progressUnavailableResponse(error, 'lesson-packages/progress') || packageProgressJsonError(error);
    }
}

/**
 * POST: the same beacon for `navigator.sendBeacon` on tab close (Phase 6 gap 7).
 * Body is the same JSON as PUT, sent as text/plain or application/json; same
 * credit rules, same rate limit, same-origin only.
 */
export async function POST(request, { params }) {
    try {
        return await saveProgress(request, params, { beacon: true });
    } catch (error) {
        return progressUnavailableResponse(error, 'lesson-packages/progress') || packageProgressJsonError(error);
    }
}
