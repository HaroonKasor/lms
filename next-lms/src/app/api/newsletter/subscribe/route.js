import { NextResponse } from 'next/server';
import { codedError } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { hasMailConfig, sendNewsletterSubscriptionNotification } from '@/lib/server/mailer';
import { subscribeNewsletter } from '@/lib/server/newsletter';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';

const SUBSCRIBE_WINDOW_MS = 15 * 60 * 1000;
const SUBSCRIBE_MAX_ATTEMPTS = 8;
const SOURCE_PATTERN = /^[a-z0-9_-]{1,64}$/i;

// The footer renders the top-level error as text. Keep the shared code and
// field alongside it until the footer consumes the nested error contract.
async function footerError(response) {
    const { error: { code, message, field } } = await response.json();
    return NextResponse.json({ error: message, code, ...(field ? { field } : {}) }, {
        status: response.status,
        headers: response.headers,
    });
}

function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request) {
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) {
            const response = invalidBodyResponse.status === 413
                ? invalidBodyResponse
                : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
            return footerError(response);
        }

        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        if (!email || email.length > 320 || !isValidEmail(email)) {
            return footerError(codedError(400, 'INVALID_EMAIL', 'กรุณากรอกอีเมลให้ถูกต้อง', 'email'));
        }

        const source = typeof body.source === 'string' ? body.source.trim() || 'footer' : body.source ?? 'footer';
        if (typeof source !== 'string' || !SOURCE_PATTERN.test(source)) {
            return footerError(codedError(400, 'INVALID_SOURCE', 'แหล่งที่มาของการสมัครไม่ถูกต้อง', 'source'));
        }

        const ip = getRequestIp(request);
        const rate = takeRateLimitToken({
            key: 'newsletter:' + ip,
            windowMs: SUBSCRIBE_WINDOW_MS,
            maxAttempts: SUBSCRIBE_MAX_ATTEMPTS,
        });
        if (!rate.allowed) {
            return footerError(codedError(429, 'RATE_LIMITED', 'มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง', null, {
                'Retry-After': String(rate.retryAfterSeconds),
            }));
        }

        const { state } = await subscribeNewsletter({
            email,
            source,
            requestedIp: ip,
            userAgent: request.headers.get('user-agent') || '',
        });

        if ((state === 'subscribed' || state === 'reactivated') && hasMailConfig()) {
            const notifyTo = String(process.env.NEWSLETTER_NOTIFY_TO || '').trim();
            if (notifyTo) {
                sendNewsletterSubscriptionNotification({ notifyTo, subscriberEmail: email, source }).catch(() => {
                    console.error('[newsletter/subscribe] notify email failed');
                });
            } else {
                console.warn('[newsletter/subscribe] NEWSLETTER_NOTIFY_TO is not configured');
            }
        }

        return NextResponse.json({
            success: true,
            state: 'subscribed',
            message: 'Subscription successful.',
        });
    } catch {
        console.error('[newsletter/subscribe] failed');
        return footerError(codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง'));
    }
}
