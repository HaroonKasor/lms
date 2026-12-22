import { NextResponse } from 'next/server';
import { verifyEmailToken } from '@/lib/server/email-verification';
import { codedError } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

// base64url of 32 random bytes is 43 characters.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,128}$/;

function wantsJson(request) {
    return String(request.headers.get('accept') || '').includes('application/json');
}

/**
 * GET /api/auth/verify-email?token= — the emailed link.
 * Browser: 303 to /verify-email?status=ok|expired|invalid.
 * JSON (Accept: application/json): 200 {success,verified} or 400
 * VERIFICATION_TOKEN_EXPIRED / INVALID_VERIFICATION_TOKEN.
 */
export async function GET(request) {
    const ip = getRequestIp(request);
    const rate = takeRateLimitToken({ key: `verify-email:${ip}`, windowMs: 10 * 60 * 1000, maxAttempts: 30 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ลองบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const token = String(new URL(request.url).searchParams.get('token') || '').trim();
    let status = 'invalid';
    if (TOKEN_PATTERN.test(token)) {
        try {
            status = await verifyEmailToken(token);
        } catch {
            if (wantsJson(request)) return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
            status = 'invalid';
        }
    }
    if (wantsJson(request)) {
        if (status === 'ok') return NextResponse.json({ success: true, verified: true });
        return status === 'expired'
            ? codedError(400, 'VERIFICATION_TOKEN_EXPIRED', 'ลิงก์ยืนยันอีเมลหมดอายุแล้ว กรุณาขอลิงก์ใหม่')
            : codedError(400, 'INVALID_VERIFICATION_TOKEN', 'ลิงก์ยืนยันอีเมลไม่ถูกต้อง กรุณาขอลิงก์ใหม่');
    }
    const configured = String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim();
    let origin = request.nextUrl.origin;
    try { if (configured) origin = new URL(configured).origin; } catch { /* configured origin is optional in local development */ }
    const destination = new URL('/verify-email', origin);
    destination.searchParams.set('status', status);
    return NextResponse.redirect(destination, 303);
}
