import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRequestIp } from '@/lib/server/auth';
import { accountLimiterIp } from '@/lib/request-ip';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import { cleanupPasswordResetTokens, createPasswordResetToken } from '@/lib/server/password-reset';
import { sendPasswordResetEmail } from '@/lib/server/mailer';
import { codedError } from '@/lib/server/api-errors';

const FORGOT_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_MAX_ATTEMPTS = 5;
const RESET_TOKEN_TTL_MINUTES = 30;
const GENERIC_FORGOT_PASSWORD_RESPONSE = {
    success: true,
    message: 'If the email is registered, a password reset link will be sent shortly.',
};

function buildResetUrl(request, token) {
    const explicitBase = String(process.env.PASSWORD_RESET_BASE_URL || '').trim();
    const fallbackBase = String(process.env.NEXT_PUBLIC_APP_URL || '').trim();
    const origin = request?.nextUrl?.origin || fallbackBase || 'http://localhost:8080';

    let base = origin;
    if (explicitBase) {
        try {
            // eslint-disable-next-line no-new
            new URL(explicitBase);
            base = explicitBase;
        } catch {
            base = origin;
        }
    }

    const url = new URL('/reset-password', base);
    url.searchParams.set('token', token);
    return url.toString();
}

export async function POST(request) {
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse.status === 413 ? invalidBodyResponse : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');

        const email = String(body?.email || '').trim().toLowerCase();
        if (!email) {
            return codedError(400, 'INVALID_EMAIL', 'กรอกอีเมล', 'email');
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (email.length > 255 || !emailRegex.test(email)) {
            return codedError(400, 'INVALID_EMAIL', 'รูปแบบอีเมลไม่ถูกต้อง', 'email');
        }

        const ip = getRequestIp(request);
        // An unvouched address keys by the e-mail alone (security review M1).
        const limiterKey = `forgot-password:${accountLimiterIp(ip)}:${email}`;
        const rate = takeRateLimitToken({
            key: limiterKey,
            windowMs: FORGOT_WINDOW_MS,
            maxAttempts: FORGOT_MAX_ATTEMPTS,
        });
        if (!rate.allowed) {
            return codedError(429, 'RATE_LIMITED', 'ขอลิงก์บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
        }

        const user = await prisma.user.findFirst({
            where: {
                email,
                status: 'active',
            },
            include: { profile: true },
        });

        if (user) {
            try {
                await cleanupPasswordResetTokens(user.id);
                const { token } = await createPasswordResetToken({
                    userId: user.id,
                    requestedIp: ip,
                    ttlMinutes: RESET_TOKEN_TTL_MINUTES,
                });

                const resetUrl = buildResetUrl(request, token);
                const fullName = `${String(user.profile?.firstName || '').trim()} ${String(user.profile?.lastName || '').trim()}`.trim();

                // Not awaited: waiting on the mail server only for registered
                // addresses would let response time reveal who has an account.
                sendPasswordResetEmail({
                    to: user.email,
                    name: fullName || user.username || user.email,
                    resetUrl,
                    ttlMinutes: RESET_TOKEN_TTL_MINUTES,
                }).catch(() => console.error('[auth/forgot-password] email delivery failed'));
            } catch (resetErr) {
                console.error('[auth/forgot-password] email flow failed', { name: resetErr?.name, code: resetErr?.code });
            }
        }

        return NextResponse.json(GENERIC_FORGOT_PASSWORD_RESPONSE);
    } catch (err) {
        console.error('[auth/forgot-password] failed', err);
        const message = String(err?.message || '');
        if (message.includes('Email service is not configured')) {
            return NextResponse.json(GENERIC_FORGOT_PASSWORD_RESPONSE);
        }
        if (String(err?.code || '').toUpperCase() === 'ETIMEDOUT' || message.toLowerCase().includes('timeout')) {
            return NextResponse.json(GENERIC_FORGOT_PASSWORD_RESPONSE);
        }
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
