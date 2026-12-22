import { NextResponse } from 'next/server';
import {
    createSessionToken,
    getCandidateCookieDomains,
    getLogoutMarkerCookieOptions,
    getSessionCookieOptions,
    LOGOUT_MARKER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    SESSION_NON_REMEMBER_TTL_SECONDS,
    SESSION_TTL_SECONDS,
    verifySessionToken,
} from '@/lib/session';
import { triggerEnrollmentExpiryReminderSweep } from '@/lib/server/enrollment-email-reminders';
import prisma from '@/lib/prisma';
import { isSessionRevoked } from '@/lib/server/session-revocation';

function clearSessionCookie(response, request) {
    const base = {
        ...getSessionCookieOptions(0),
        maxAge: 0,
        expires: new Date(0),
    };

    response.cookies.set(SESSION_COOKIE_NAME, '', {
        ...base,
        domain: undefined,
    });

    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(SESSION_COOKIE_NAME, '', {
            ...base,
            domain,
        });
    }
}

function clearLogoutMarkerCookie(response, request) {
    const base = {
        ...getLogoutMarkerCookieOptions(0),
        maxAge: 0,
        expires: new Date(0),
    };

    response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '', {
        ...base,
        domain: undefined,
    });

    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '', {
            ...base,
            domain,
        });
    }
}

export async function POST(request) {
    try {
        const isLoggedOut = request.cookies.get(LOGOUT_MARKER_COOKIE_NAME)?.value === '1';
        if (isLoggedOut) {
            const response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
            clearSessionCookie(response, request);
            return response;
        }

        const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
        const payload = await verifySessionToken(token);
        if (!payload?.uid) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        const user = await prisma.user.findUnique({ where: { id: Number(payload.uid) }, select: { tokenVersion: true, status: true, mustChangePassword: true } });
        if (!user || user.status !== 'active' || Number(payload.tv ?? 0) !== Number(user.tokenVersion ?? 0)) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        // A logged-out sign-in cannot be renewed (P7-BUG-001 / review M2).
        if (await isSessionRevoked(payload.sid)) {
            const response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
            clearSessionCookie(response, request);
            return response;
        }

        const shouldRemember = Boolean(payload?.rm);
        const ttlSeconds = shouldRemember ? SESSION_TTL_SECONDS : SESSION_NON_REMEMBER_TTL_SECONDS;
        const refreshedToken = await createSessionToken(
            {
                uid: payload.uid,
                role: payload.role || 'learner',
                tv: user.tokenVersion ?? 0,
                rm: shouldRemember ? 1 : 0,
                // Refreshes must never turn a forced-change session into an
                // unrestricted one. Read the current flag so a completed
                // change can still clear it immediately.
                mcp: user.mustChangePassword ? 1 : 0,
                // Same sign-in: the sid (revocable) and the sign-in time, so a
                // renewal never extends the absolute lifetime (review M2). A
                // token from before `at` existed starts its cap at its iat.
                sid: payload.sid,
                at: payload.at || payload.iat,
            },
            { ttlSeconds }
        );

        const response = NextResponse.json({ success: true });
        clearLogoutMarkerCookie(response, request);
        response.cookies.set(
            SESSION_COOKIE_NAME,
            refreshedToken,
            shouldRemember ? getSessionCookieOptions(ttlSeconds) : getSessionCookieOptions(null)
        );

        // Trigger a throttled background-like sweep for "course expires in 3 days" reminder emails.
        // The sweep is best-effort and should never block session refresh success.
        triggerEnrollmentExpiryReminderSweep().catch((sweepErr) => {
            console.error('[auth/touch] enrollment reminder sweep failed', sweepErr);
        });

        return response;
    } catch (err) {
        console.error('[auth/touch] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
