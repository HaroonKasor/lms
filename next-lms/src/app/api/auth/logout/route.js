import { NextResponse } from 'next/server';
import {
    appendScopedCookie,
    getLogoutMarkerCookieOptions,
    getSessionCookieOptions,
    LOGOUT_MARKER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    verifySessionToken,
} from '@/lib/session';
import { revokeSessionPayload } from '@/lib/server/session-revocation';
import { codedError } from '@/lib/server/api-errors';
import { isSameOriginRequest } from '@/lib/server/qr-enroll';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

/**
 * Ends the presented sign-in on the server (P7-BUG-001 / security review M2):
 * its sid is revoked, so the same cookie value is refused afterwards (401) by
 * every route and by /api/auth/touch. Other devices stay signed in; see
 * src/lib/server/session-revocation.js for the decision. An invalid, expired
 * or missing cookie still gets the cookies cleared.
 */
async function revokePresentedSession(request) {
    const payload = await verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (!payload?.uid) return;
    const { scope } = await revokeSessionPayload(payload);
    try {
        await writeAdminAudit({
            organizationId: await ensureDefaultOrganization(),
            actorUserId: Number(payload.uid),
            action: 'LOGOUT',
            entity: 'SESSION',
            entityId: Number(payload.uid),
            message: scope === 'all' ? 'Signed out (all sessions: token without a session id)' : 'Signed out (this session)',
            details: { scope },
        });
    } catch {
        // The session is already revoked; a failed audit write must not undo the logout.
    }
}

async function handleLogout(request) {
    let response;
    try {
        await revokePresentedSession(request);
        response = NextResponse.json({ success: true });
    } catch {
        // The browser cookies are still cleared below; the caller learns the
        // server-side end failed and can retry.
        console.error('[auth/logout] revoke failed');
        response = codedError(503, 'LOGOUT_FAILED', 'ออกจากระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    }
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    appendScopedCookie(response.headers, request, SESSION_COOKIE_NAME, '', {
        ...getSessionCookieOptions(0),
        expires: new Date(0),
    });
    appendScopedCookie(response.headers, request, LOGOUT_MARKER_COOKIE_NAME, '1', getLogoutMarkerCookieOptions());
    return response;
}

export async function POST(request) {
    // SameSite=Lax protects the session cookie on cross-site POSTs, but such
    // requests must also be refused before issuing cookie-clearing headers.
    // Headerless API clients can still sign out their presented session.
    const site = request.headers.get('sec-fetch-site');
    const origin = request.headers.get('origin');
    if ((site && site !== 'same-origin') || (origin && !isSameOriginRequest(request))) {
        return codedError(403, 'CROSS_SITE_REQUEST', 'คำขอนี้ต้องมาจากหน้าเว็บของ GoSkillUp');
    }
    return handleLogout(request);
}

export async function GET() {
    return codedError(405, 'METHOD_NOT_ALLOWED', 'กรุณาใช้ POST เพื่อออกจากระบบ', null, { Allow: 'POST', 'Cache-Control': 'no-store' });
}

export async function HEAD() {
    return GET();
}
