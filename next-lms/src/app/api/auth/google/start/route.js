import { NextResponse } from 'next/server';
import { createSessionToken, getSessionCookieOptions } from '@/lib/session';
import { safeNextPath } from '@/lib/server/safe-next-path';

const OAUTH_STATE_COOKIE = 'lms_oauth_google_state';
const OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

const normalizeNextPath = (rawNext) => safeNextPath(rawNext, '');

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

const base64Url = (bytes) => Buffer.from(bytes).toString('base64url');

/** CSPRNG only (security review L9: no Math.random fallback). */
function createNonce() {
    return crypto.randomUUID();
}

/**
 * PKCE (RFC 7636, S256; security review L9): a 32-byte verifier kept in the
 * HttpOnly signed state cookie, its SHA-256 challenge sent to Google.
 */
async function createPkcePair() {
    const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/**
 * GET /api/auth/google/start?next=/dashboard&rm=1
 */
export async function GET(request) {
    try {
        const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
        const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
        if (!clientId || !clientSecret) {
            const dest = new URL('/login', getAppOrigin(request));
            dest.searchParams.set('error', 'google_not_configured');
            return NextResponse.redirect(dest.toString());
        }

        const url = new URL(request.url);
        const next = normalizeNextPath(url.searchParams.get('next')) || '';
        const rememberMe = url.searchParams.get('rm') === '1';
        const nonce = createNonce();
        const pkce = await createPkcePair();
        const origin = getAppOrigin(request);
        const redirectUri = new URL('/api/auth/google/callback', origin).toString();

        const stateToken = await createSessionToken(
            {
                typ: 'oauth-google',
                nonce,
                next,
                rm: rememberMe ? 1 : 0,
                cv: pkce.verifier,
            },
            { ttlSeconds: OAUTH_STATE_TTL_SECONDS }
        );

        const authorizeUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authorizeUrl.searchParams.set('client_id', clientId);
        authorizeUrl.searchParams.set('redirect_uri', redirectUri);
        authorizeUrl.searchParams.set('response_type', 'code');
        authorizeUrl.searchParams.set('scope', 'openid email profile');
        authorizeUrl.searchParams.set('state', nonce);
        authorizeUrl.searchParams.set('code_challenge', pkce.challenge);
        authorizeUrl.searchParams.set('code_challenge_method', 'S256');
        authorizeUrl.searchParams.set('prompt', 'select_account');

        const response = NextResponse.redirect(authorizeUrl.toString());
        response.cookies.set(OAUTH_STATE_COOKIE, stateToken, getSessionCookieOptions(OAUTH_STATE_TTL_SECONDS));
        return response;
    } catch (err) {
        console.error('[auth/google/start] failed', err instanceof Error ? err.message : 'unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
