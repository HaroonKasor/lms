// Shared request plumbing for the question-bank routes.
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { qbError, respondQbError } from './errors';

const WRITE_WINDOW_MS = 10 * 60 * 1000;

function rateLimit(key, maxAttempts) {
    const rate = takeRateLimitToken({ key, windowMs: WRITE_WINDOW_MS, maxAttempts });
    if (!rate.allowed) {
        const error = qbError('RATE_LIMITED', 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่');
        error.headers = { 'Retry-After': String(rate.retryAfterSeconds) };
        throw error;
    }
}

async function jsonBody(request) {
    const parsed = await readJsonBody(request);
    if (parsed.response) throw qbError('INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง', null, parsed.response.status);
    return parsed.data;
}

/**
 * Admin or instructor context. `write` applies the per-user write limit,
 * `body` parses a JSON object body.
 */
export async function adminRoute(request, run, { write = false, body = false, limit = 120, limitKey = 'qb-write' } = {}) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        if (write) rateLimit(`${limitKey}:${auth.session.uid}`, limit);
        const organizationId = await ensureDefaultOrganization();
        const url = new URL(request.url);
        const ctx = { session: auth.session, organizationId, requestInfo: { path: url.pathname, method: request.method } };
        const data = body ? await jsonBody(request) : undefined;
        return await run(ctx, data, url);
    } catch (error) {
        return respondQbError(error, 'question-bank');
    }
}

/** Signed-in learner context for the attempt flow. */
export async function learnerRoute(request, run, { body = false, limit = null, limitKey = null } = {}) {
    try {
        const auth = await requireSession(request);
        if (auth.response) return auth.response;
        if (limit) rateLimit(`${limitKey}:${auth.session.uid}`, limit);
        const data = body ? await jsonBody(request) : undefined;
        return await run(auth.session, data);
    } catch (error) {
        return respondQbError(error, 'quiz-attempts');
    }
}

export function json(data, status = 200) {
    return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

/** page/pageSize from a query string (pageSize ≤ 100). */
export function pageOf(url) {
    const page = Number(url.searchParams.get('page') || 1);
    const pageSize = Number(url.searchParams.get('pageSize') || 20);
    if (!Number.isInteger(page) || page < 1 || page > 10_000) throw qbError('INVALID_PAGE', 'หน้าไม่ถูกต้อง', 'page');
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw qbError('INVALID_PAGE', 'จำนวนต่อหน้าต้องเป็น 1–100', 'pageSize');
    return { page, pageSize };
}
