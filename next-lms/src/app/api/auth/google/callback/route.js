import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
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
import {
    ensureDefaultOrganization,
    ensureUserRole,
    getUserDisplayName,
    listUserRoleCodes,
    mapRoleCodesToSessionRole,
} from '@/lib/server/enterprise-context';
import { AUTH_PROVIDER_GOOGLE, upsertUserAuthIdentity } from '@/lib/server/user-auth-identities';
import { safeNextPath } from '@/lib/server/safe-next-path';
import { recordLoginEvent } from '@/lib/server/login-events';
import { mustChangePasswordOnGoogleLogin } from '@/lib/server/account';
import { writeAdminAudit } from '@/lib/server/admin-audit';

// Only what sign-in needs (no password hash leaves the transaction).
const SIGN_IN_USER_SELECT = {
    id: true, username: true, email: true, status: true, deletedAt: true, purgedAt: true,
    emailVerified: true, tokenVersion: true, mustChangePassword: true, passwordSetAt: true,
    profile: { select: { avatarUrl: true } },
};

class GoogleSignInRefused extends Error {
    constructor(reason) {
        super(reason);
        this.reason = reason;
    }
}

/** A 256-bit server secret nobody knows (CSPRNG; security review L9). */
function unusableSecret() {
    return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

const OAUTH_STATE_COOKIE = 'lms_oauth_google_state';

function getAppOrigin(request) {
    const envOrigin = String(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim();
    if (envOrigin) {
        try {
            return new URL(envOrigin).origin;
        } catch {
            // ignore invalid env origin
        }
    }
    return request?.nextUrl?.origin || new URL(request.url).origin;
}

const normalizeNextPath = (rawNext) => safeNextPath(rawNext, '');

function clearOAuthStateCookie(response, request) {
    const base = {
        ...getSessionCookieOptions(0),
        maxAge: 0,
        expires: new Date(0),
        path: '/',
    };

    response.cookies.set(OAUTH_STATE_COOKIE, '', { ...base, domain: undefined });
    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(OAUTH_STATE_COOKIE, '', { ...base, domain });
    }
}

function clearLogoutMarkerCookie(response, request) {
    const base = {
        ...getLogoutMarkerCookieOptions(0),
        maxAge: 0,
        expires: new Date(0),
    };

    response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '', { ...base, domain: undefined });
    const domains = getCandidateCookieDomains(request);
    for (const domain of domains) {
        response.cookies.set(LOGOUT_MARKER_COOKIE_NAME, '', { ...base, domain });
    }
}

function splitName(fullName) {
    const value = String(fullName || '').trim();
    if (!value) return { firstName: null, lastName: null };
    const parts = value.split(/\s+/);
    const firstName = parts.shift() || null;
    const lastName = parts.length ? parts.join(' ') : null;
    return { firstName, lastName };
}

function normalizeUsernameFromEmail(email) {
    const local = String(email || '').split('@')[0] || '';
    const base = local.toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const trimmed = base.slice(0, 100);
    return trimmed || `user${Date.now()}`;
}

async function findAvailableUsername(tx, base) {
    const safeBase = String(base || '').slice(0, 90) || `user${Date.now()}`;
    for (let i = 0; i < 50; i += 1) {
        const suffix = i === 0 ? '' : `-${i}`;
        const candidate = `${safeBase}${suffix}`.slice(0, 100);
        const exists = await tx.user.findUnique({ where: { username: candidate } });
        if (!exists) return candidate;
    }
    return `user${Date.now()}`;
}

async function exchangeCodeForTokens({ code, redirectUri, codeVerifier }) {
    const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) {
        return { error: 'Google OAuth is not configured' };
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
            // PKCE (RFC 7636): proves this server started the flow.
            code_verifier: codeVerifier,
        }).toString(),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        return { error: data?.error_description || data?.error || 'Failed to exchange code' };
    }

    return { tokens: data };
}

async function fetchGoogleUserInfo(accessToken) {
    const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        return { error: data?.error_description || data?.error || 'Failed to fetch user info' };
    }
    return { userInfo: data };
}

/**
 * GET /api/auth/google/callback?code=...&state=...
 */
export async function GET(request) {
    try {
        const url = new URL(request.url);
        const error = url.searchParams.get('error');
        if (error) {
            const dest = new URL('/login', getAppOrigin(request));
            dest.searchParams.set('error', `google_${error}`);
            return NextResponse.redirect(dest.toString());
        }

        const code = String(url.searchParams.get('code') || '').trim();
        const state = String(url.searchParams.get('state') || '').trim();
        if (!code || !state) {
            const dest = new URL('/login', getAppOrigin(request));
            dest.searchParams.set('error', 'google_missing_code');
            return NextResponse.redirect(dest.toString());
        }

        const stateToken = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
        const payload = await verifySessionToken(stateToken);
        const expectedNonce = String(payload?.nonce || '');
        const rememberMe = Boolean(payload?.rm);
        const next = normalizeNextPath(payload?.next) || '';

        const codeVerifier = String(payload?.cv || '');
        if (!payload || payload?.typ !== 'oauth-google' || !expectedNonce || expectedNonce !== state || !/^[A-Za-z0-9_-]{43,128}$/.test(codeVerifier)) {
            const dest = new URL('/login', getAppOrigin(request));
            dest.searchParams.set('error', 'google_invalid_state');
            return NextResponse.redirect(dest.toString());
        }

        const origin = getAppOrigin(request);
        const redirectUri = new URL('/api/auth/google/callback', origin).toString();
        const { tokens, error: tokenError } = await exchangeCodeForTokens({ code, redirectUri, codeVerifier });
        if (tokenError || !tokens?.access_token) {
            const dest = new URL('/login', origin);
            dest.searchParams.set('error', 'google_token_exchange_failed');
            return NextResponse.redirect(dest.toString());
        }

        const { userInfo, error: userInfoError } = await fetchGoogleUserInfo(tokens.access_token);
        if (userInfoError || !userInfo?.email) {
            const dest = new URL('/login', origin);
            dest.searchParams.set('error', 'google_userinfo_failed');
            return NextResponse.redirect(dest.toString());
        }

        if (userInfo.email_verified === false) {
            const dest = new URL('/login', origin);
            dest.searchParams.set('error', 'google_email_unverified');
            return NextResponse.redirect(dest.toString());
        }

        const email = String(userInfo.email || '').trim().toLowerCase();
        const fullName = String(userInfo.name || '').trim();
        const pictureUrl = String(userInfo.picture || '').trim();
        const googleSub = String(userInfo.sub || '').trim();
        const { firstName, lastName } = splitName(fullName);

        const organizationId = await ensureDefaultOrganization();

        let discardedPassword = false;
        let user;
        try {
            user = await prisma.$transaction(async (tx) => {
            // Security review H3: an already linked Google account (`sub`)
            // wins; the e-mail only links a first Google sign-in.
            let existing = null;
            if (googleSub) {
                const identity = await tx.userAuthIdentity.findUnique({
                    where: { provider_providerUserId: { provider: AUTH_PROVIDER_GOOGLE, providerUserId: googleSub } },
                    select: { userId: true },
                });
                if (identity) existing = await tx.user.findUnique({ where: { id: identity.userId }, select: SIGN_IN_USER_SELECT });
            }
            if (!existing) existing = await tx.user.findFirst({ where: { email }, select: SIGN_IN_USER_SELECT });

            if (existing) {
                // Closed, suspended, trashed or purged accounts are refused
                // before anything is written (H3 / L9).
                if (existing.status !== 'active' || existing.deletedAt || existing.purgedAt) throw new GoogleSignInRefused('google_account_closed');
                if (!existing.profile?.avatarUrl && pictureUrl) {
                    await tx.userProfile.upsert({
                        where: { userId: existing.id },
                        update: { avatarUrl: pictureUrl.slice(0, 500) },
                        create: { userId: existing.id, avatarUrl: pictureUrl.slice(0, 500) },
                    });
                }
                if (!existing.emailVerified) {
                    // Pre-account takeover (H3): whoever registered this unverified
                    // address may not own it, and Google has just proved who does.
                    // The earlier password and every session it opened are discarded.
                    discardedPassword = true;
                    return tx.user.update({
                        where: { id: existing.id },
                        data: {
                            lastLoginAt: new Date(),
                            emailVerified: true,
                            passwordHash: await hashPassword(unusableSecret()),
                            passwordSetAt: null,
                            tokenVersion: { increment: 1 },
                        },
                        select: SIGN_IN_USER_SELECT,
                    });
                }
                return tx.user.update({
                    where: { id: existing.id },
                    data: { lastLoginAt: new Date() },
                    select: SIGN_IN_USER_SELECT,
                });
            }

            const usernameBase = normalizeUsernameFromEmail(email);
            const username = await findAvailableUsername(tx, usernameBase);
            const passwordHash = await hashPassword(unusableSecret());

            const created = await tx.user.create({
                data: {
                    username,
                    email,
                    passwordHash,
                    passwordSetAt: null,
                    status: 'active',
                    emailVerified: true,
                    lastLoginAt: new Date(),
                    profile: {
                        create: {
                            firstName,
                            lastName,
                            avatarUrl: pictureUrl ? pictureUrl.slice(0, 500) : null,
                        },
                    },
                },
                select: SIGN_IN_USER_SELECT,
            });

            await ensureUserRole(tx, {
                organizationId,
                userId: created.id,
                roleCode: 'LEARNER',
            });

            return created;
            });
        } catch (refusal) {
            if (!(refusal instanceof GoogleSignInRefused)) throw refusal;
            const dest = new URL('/login', origin);
            dest.searchParams.set('error', refusal.reason);
            const response = NextResponse.redirect(dest.toString());
            clearOAuthStateCookie(response, request);
            return response;
        }
        if (discardedPassword) {
            await writeAdminAudit({
                organizationId,
                actorUserId: Number(user.id),
                action: 'UPDATE',
                entity: 'USER',
                entityId: Number(user.id),
                message: 'Google verified an unverified account: earlier password and sessions discarded',
                severity: 'warning',
                details: { provider: AUTH_PROVIDER_GOOGLE, reason: 'PRE_ACCOUNT_TAKEOVER_GUARD' },
            }).catch(() => {});
        }

        if (googleSub) {
            try {
                await upsertUserAuthIdentity({
                    userId: Number(user.id),
                    provider: AUTH_PROVIDER_GOOGLE,
                    providerUserId: googleSub,
                    emailAtLink: email,
                    lastLoginAt: new Date(),
                });
            } catch (identityErr) {
                console.error('[auth/google/callback] identity link failed', identityErr instanceof Error ? identityErr.message : 'unknown error');
                const dest = new URL('/login', origin);
                dest.searchParams.set('error', 'google_identity_conflict');
                const response = NextResponse.redirect(dest.toString());
                clearOAuthStateCookie(response, request);
                return response;
            }
        }

        const roleCodes = await listUserRoleCodes(user.id, organizationId);
        const role = mapRoleCodesToSessionRole(roleCodes);

        const shouldRemember = Boolean(rememberMe);
        const ttlSeconds = shouldRemember ? SESSION_TTL_SECONDS : SESSION_NON_REMEMBER_TTL_SECONDS;
        const sessionToken = await createSessionToken(
            {
                uid: user.id,
                role,
                tv: user.tokenVersion ?? 0,
                rm: shouldRemember ? 1 : 0,
                // A Google-created account has a generated server secret,
                // not a password the person can change. Such accounts are
                // never marked for a forced password change on Google sign-in.
                // Existing password accounts retain the administrator flag.
                mcp: mustChangePasswordOnGoogleLogin(user) ? 1 : 0,
            },
            { ttlSeconds }
        );

        const callbackUrl = new URL('/auth/callback', origin);
        if (next) callbackUrl.searchParams.set('next', next);
        callbackUrl.searchParams.set('rm', shouldRemember ? '1' : '0');

        const response = NextResponse.redirect(callbackUrl.toString());
        response.cookies.set(
            SESSION_COOKIE_NAME,
            sessionToken,
            shouldRemember ? getSessionCookieOptions(ttlSeconds) : getSessionCookieOptions(null)
        );
        clearLogoutMarkerCookie(response, request);
        clearOAuthStateCookie(response, request);
        recordLoginEvent({ userId: user.id, request, provider: 'google' }).catch(() => {});
        return response;
    } catch (err) {
        console.error('[auth/google/callback] failed', err instanceof Error ? err.message : 'unknown error');
        const dest = new URL('/login', getAppOrigin(request));
        dest.searchParams.set('error', 'google_callback_failed');
        return NextResponse.redirect(dest.toString());
    }
}
