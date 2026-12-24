import { NextResponse } from 'next/server';
import { resolveCookiePolicyVersion } from '@/lib/cookie-consent';
import { getRequestIp, getRequestSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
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
        const requestedIp = getRequestIp(request);
        const limited = takeRateLimitToken({ key: `cookie-consent:${requestedIp || 'unknown'}`, windowMs: 60_000, maxAttempts: 30 });
        if (!limited.allowed) {
            return codedError(429, 'RATE_LIMITED', 'ส่งข้อมูลการยินยอมบ่อยเกินไป', null, { 'Retry-After': String(limited.retryAfterSeconds) });
        }

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request, { maxBytes: 4096 });
        if (invalidBodyResponse) {
            if (invalidBodyResponse.status === 413) return invalidBodyResponse;
            return codedError(invalidBodyResponse.status, 'CONSENT_PAYLOAD_INVALID', 'ข้อมูลการยินยอมไม่ถูกต้อง');
        }
        const consent = Object.hasOwn(body, 'consent') ? body.consent : body;
        if (!consent || typeof consent !== 'object' || Array.isArray(consent)) {
            return codedError(400, 'CONSENT_PAYLOAD_INVALID', 'ข้อมูลการยินยอมไม่ถูกต้อง');
        }

        const session = await getRequestSession(request);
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
            return codedError(400, 'CONSENT_PAYLOAD_INVALID', 'ข้อมูลการยินยอมไม่ถูกต้อง');
        }
        if (err?.code === 'P2003' || err?.code === 'P2025') {
            return codedError(404, 'NOT_FOUND', 'ไม่พบข้อมูลที่เกี่ยวข้อง');
        }
        console.error('[cookie-consent] failed');
        return codedError(500, 'INTERNAL_ERROR', 'ไม่สามารถบันทึกข้อมูลการยินยอมได้');
    }
}

