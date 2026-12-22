import { NextResponse } from 'next/server';
import { configuredAppOrigin, qrConfirmPath, QR_TOKEN_MAX } from '@/lib/server/qr-enroll';

/**
 * GET /enroll/qr?t= — old QR links. Never enrols (a GET that wrote let any
 * site enrol a signed-in learner). It only forwards to the read-only confirm
 * page; the learner confirms there with POST /api/enroll/qr. Visitors see the
 * login prompt on the confirm page, whose login link returns to it.
 */
export async function GET(request) {
    const requestUrl = new URL(request.url);
    const origin = configuredAppOrigin() || requestUrl.origin;
    const token = String(requestUrl.searchParams.get('t') || '').trim();
    const destination = new URL(token && token.length <= QR_TOKEN_MAX ? qrConfirmPath(token) : '/enroll/qr/confirm', origin);
    const response = NextResponse.redirect(destination, 307);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
}
