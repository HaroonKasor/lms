import { NextResponse } from 'next/server';
import {
    getCandidateCookieDomains,
    getLogoutMarkerCookieOptions,
    getSessionCookieOptions,
    LOGOUT_MARKER_COOKIE_NAME,
    LOGOUT_MARKER_TTL_SECONDS,
    SESSION_COOKIE_NAME,
    verifySessionToken,
} from '@/lib/session';
import { revokeSessionPayload } from '@/lib/server/session-revocation';
import { codedError } from '@/lib/server/api-errors';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

function clearSessionCookie(response, request) {
    const base = {
        ...getSessionCookieOptions(0),
        maxAge: 0,
        expires: new Date(0),
        value: '',
    };

    // Host-only cookie clear
    response.cookies.set(SESSION_COOKIE_NAME, '', {
        ...base,
        domain: undefined,
    });

    // Domain-scoped cookie clear (for legacy/proxy setups)
    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(SESSION_COOKIE_NAME, '', {
            ...base,
            domain,
        });
    }
}

function setLogoutMarkerCookie(response, request) {
    const base = {
        ...getLogoutMarkerCookieOptions(LOGOUT_MARKER_TTL_SECONDS),
    };

    response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '1', {
        ...base,
        domain: undefined,
    });

    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '1', {
            ...base,
            domain,
        });
    }
}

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
    } catch (error) {
        // The browser cookies are still cleared below; the caller learns the
        // server-side end failed and can retry.
        console.error('[auth/logout] revoke failed', error instanceof Error ? error.message : 'unknown error');
        response = codedError(503, 'LOGOUT_FAILED', 'ออกจากระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    }
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    clearSessionCookie(response, request);
    setLogoutMarkerCookie(response, request);
    return response;
}

export async function POST(request) {
    return handleLogout(request);
}

// Support old clients/links that call GET /api/auth/logout
export async function GET(request) {
    return handleLogout(request);
}
