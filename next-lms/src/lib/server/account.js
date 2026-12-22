import { createSessionToken, getSessionCookieOptions, SESSION_COOKIE_NAME, SESSION_NON_REMEMBER_TTL_SECONDS, SESSION_TTL_SECONDS, verifySessionToken } from '@/lib/session';
import { codedError } from '@/lib/server/api-errors';

export function accountError(status, code, field = null) {
    return codedError(status, code, code, field);
}

/** A provider-only account has no user-selected password to rotate. */
export function mustChangePasswordOnGoogleLogin(user) {
    return Boolean(user?.mustChangePassword && user?.passwordSetAt);
}

export async function reissueSessionCookie(response, request, { uid, role, tokenVersion, mustChangePassword = false }) {
    const payload = await verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const remember = Boolean(payload?.rm);
    const ttl = remember ? SESSION_TTL_SECONDS : SESSION_NON_REMEMBER_TTL_SECONDS;
    // The same sign-in continues: keep its sid and sign-in time (absolute cap, review M2).
    const token = await createSessionToken({ uid, role, tv: tokenVersion, rm: remember ? 1 : 0, mcp: mustChangePassword ? 1 : 0, sid: payload?.sid, at: payload?.at || payload?.iat }, { ttlSeconds: ttl });
    response.cookies.set(SESSION_COOKIE_NAME, token, remember ? getSessionCookieOptions(ttl) : getSessionCookieOptions(null));
}

export function profileProjection(user, providers = [], prefs = null) {
    const profile = user?.profile || {};
    const firstName = profile.firstName || null;
    const lastName = profile.lastName || null;
    return {
        // A learner-chosen display name wins; otherwise first + last name.
        displayName: String(profile.displayName || '').trim() || [firstName, lastName].filter(Boolean).join(' ').trim() || user?.username || '',
        customDisplayName: String(profile.displayName || '').trim() || null,
        firstName, lastName, email: user?.email || '', phone: profile.phone || null,
        avatarUrl: profile.avatarUrl || null, organization: profile.organization || null,
        position: profile.position || null, notificationPrefs: {
            courseReminders: prefs?.courseReminders ?? true,
            certificateIssued: prefs?.certificateIssued ?? true,
            newCourseAnnouncements: prefs?.newCourseAnnouncements ?? true,
        },
        authMethods: { password: Boolean(user?.passwordSetAt), google: providers.includes('google') },
        emailVerified: Boolean(user?.emailVerified), createdAt: user?.createdAt || null,
    };
}
