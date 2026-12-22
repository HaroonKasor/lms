import { NextResponse } from 'next/server';
import { resolveCookiePolicyVersion } from '@/lib/cookie-consent';
import { getRequestIp, getRequestSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { logCookieConsent } from '@/lib/server/cookie-consent';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

export async function GET() {
    return NextResponse.json({
        success: true,
        policyVersion: resolveCookiePolicyVersion(),
    });
}

export async function POST(request) {
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        const consent = body?.consent && typeof body.consent === 'object' ? body.consent : body;
        if (!consent || typeof consent !== 'object') {
            return NextResponse.json({ error: 'Missing consent payload' }, { status: 400 });
        }

        const session = await getRequestSession(request);
        const requestedIp = getRequestIp(request);
        const limited = takeRateLimitToken({ key: `cookie-consent:${requestedIp || 'unknown'}`, windowMs: 60_000, maxAttempts: 30 });
        if (!limited.allowed) {
            return NextResponse.json({ code: 'RATE_LIMITED', error: 'ส่งข้อมูลการยินยอมบ่อยเกินไป' }, { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } });
        }
        const userAgent = request.headers.get('user-agent') || null;

        const payload = await logCookieConsent({
            consent,
            userId: session?.uid || null,
            requestedIp,
            userAgent,
        });

        return NextResponse.json({
            success: true,
            policyVersion: payload.policyVersion,
            choice: payload.choice,
            categories: payload.categories,
        });
    } catch (err) {
        if (err?.code === 'CONSENT_PAYLOAD_INVALID') {
            return NextResponse.json({ code: 'CONSENT_PAYLOAD_INVALID', error: 'ข้อมูลการยินยอมไม่ถูกต้อง' }, { status: 400 });
        }
        console.error('[cookie-consent] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

