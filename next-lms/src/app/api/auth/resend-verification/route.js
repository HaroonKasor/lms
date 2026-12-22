import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { getVerificationUrl, issueVerificationToken } from '@/lib/server/email-verification';
import { hasMailConfig, sendEmailVerificationEmail } from '@/lib/server/mailer';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request) {
    const ip = getRequestIp(request);
    const rate = takeRateLimitToken({ key: `resend-verification:${ip}`, windowMs: 10 * 60 * 1000, maxAttempts: 5 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ลองบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const { data, response } = await readJsonBody(request);
    if (response) return response.status === 413 ? response : codedError(400, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
    if (!data || Array.isArray(data) || typeof data !== 'object' || typeof data.email !== 'string') return codedError(400, 'INVALID_EMAIL', 'รูปแบบอีเมลไม่ถูกต้อง', 'email');
    const email = data.email.trim().toLowerCase();
    if (!email || email.length > 255 || !emailPattern.test(email)) {
        return codedError(400, 'INVALID_EMAIL', 'รูปแบบอีเมลไม่ถูกต้อง', 'email');
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { profile: true } });
    if (user && !user.emailVerified && hasMailConfig()) {
        const { token } = await issueVerificationToken(user.id);
        sendEmailVerificationEmail({
            to: user.email,
            name: [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ') || user.username,
            verificationUrl: getVerificationUrl(request, token),
        }).catch(() => console.error('[auth/resend-verification] email delivery failed'));
    }
    return NextResponse.json({ success: true });
}
