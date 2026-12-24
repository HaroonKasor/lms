const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const SESSION_COOKIE_NAME = 'lms_session';
export const LOGOUT_MARKER_COOKIE_NAME = 'lms_logged_out';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const SESSION_NON_REMEMBER_TTL_SECONDS = 60 * 60 * 12; // 12 hours
export const LOGOUT_MARKER_TTL_SECONDS = 60 * 10; // 10 minutes

function parsePositiveInt(raw, fallback) {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return fallback;
    return Math.floor(value);
}

export const SESSION_IDLE_TIMEOUT_SECONDS = parsePositiveInt(
    process.env.SESSION_IDLE_TIMEOUT_SECONDS,
    60 * 90 // 1h30m
);

// Absolute session lifetime (security review M2; OWASP Session Management
// Cheat Sheet, "Absolute Timeout": the maximum time a session can be active,
// whatever the activity). Counted from the sign-in (`at` claim), which
// /api/auth/touch carries forward and can never move.
export const SESSION_ABSOLUTE_TIMEOUT_SECONDS = parsePositiveInt(
    process.env.SESSION_ABSOLUTE_TIMEOUT_SECONDS,
    60 * 60 * 12 // 12 hours (no "remember me")
);
export const SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS = parsePositiveInt(
    process.env.SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS,
    60 * 60 * 24 * 30 // 30 days ("remember me")
);

/** The absolute cap for a session payload (`rm` = remember me). */
export function sessionAbsoluteTimeoutSeconds(payload) {
    return payload?.rm ? SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS : SESSION_ABSOLUTE_TIMEOUT_SECONDS;
}

/** A random 128-bit session id (hex, 32 chars) naming one logical sign-in. */
export function newSessionId() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const SESSION_ID_PATTERN = /^[0-9a-f]{32}$/;

const isUserPayload = (payload) => {
    const uid = Number(payload?.uid || 0);
    return Number.isInteger(uid) && uid > 0;
};

function toBase64UrlFromBytes(bytes) {
    let base64;
    if (typeof btoa === 'function') {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
            binary += String.fromCharCode(bytes[i]);
        }
        base64 = btoa(binary);
    } else {
        base64 = Buffer.from(bytes).toString('base64');
    }
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64UrlToBytes(base64Url) {
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padding = '='.repeat((4 - (base64.length % 4)) % 4);
    if (typeof atob === 'function') {
        const binary = atob(base64 + padding);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
    return new Uint8Array(Buffer.from(base64 + padding, 'base64'));
}

function toBase64UrlFromString(value) {
    return toBase64UrlFromBytes(encoder.encode(value));
}

function fromBase64UrlToString(value) {
    return decoder.decode(fromBase64UrlToBytes(value));
}

function secureEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let mismatch = 0;
    for (let i = 0; i < a.length; i += 1) {
        mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return mismatch === 0;
}

async function sign(value, secret) {
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
    return toBase64UrlFromBytes(new Uint8Array(sig));
}

export function getSessionSecret() {
    const secret = process.env.SESSION_SECRET || process.env.NEXTAUTH_SECRET;
    const trimmed = secret?.trim();
    if (!trimmed) throw new Error('SESSION_SECRET is required');
    // Keep the production validation in sync with docker/entrypoint.sh.
    if (process.env.NODE_ENV === 'production' && (
        trimmed.length < 32 || /^(.)\1*$/su.test(trimmed)
        || /^(?:change[-_ ]?(?:me|this)|replace[-_ ]?(?:me|with)|your[-_ ]?(?:(?:session|nextauth)[-_ ]?)?secret|(?:dev|example|default|dummy|test)[-_ ]?(?:session[-_ ]?)?secret|placeholder)(?:$|[-_ ])/i.test(trimmed)
    )) {
        throw new Error('SESSION_SECRET must be at least 32 characters and must not be a placeholder or repeated character in production');
    }
    return secret;
}

function shouldUseSecureCookie() {
    const explicit = String(process.env.SESSION_COOKIE_SECURE || '').trim().toLowerCase();
    if (explicit === 'true' || explicit === '1') return true;
    if (process.env.NODE_ENV !== 'production' && (explicit === 'false' || explicit === '0')) return false;

    if (process.env.NODE_ENV !== 'production') return false;
    const appUrl = String(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim();
    if (/^http:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(appUrl)) {
        return false;
    }
    return true;
}

export function getSessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
    const options = {
        httpOnly: true,
        sameSite: 'lax',
        secure: shouldUseSecureCookie(),
        path: '/',
    };
    if (Number.isFinite(maxAge) && maxAge >= 0) {
        options.maxAge = maxAge;
    }
    return options;
}

export function getLogoutMarkerCookieOptions(maxAge = LOGOUT_MARKER_TTL_SECONDS) {
    const options = {
        httpOnly: true,
        sameSite: 'lax',
        secure: shouldUseSecureCookie(),
        path: '/',
    };
    if (Number.isFinite(maxAge) && maxAge >= 0) {
        options.maxAge = maxAge;
    }
    return options;
}

export function getCandidateCookieDomains(request) {
    const host = String(request?.headers?.get('host') || '')
        .trim()
        .toLowerCase()
        .replace(/:\d+$/, '');
    if (!host) return [];
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') return [];
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return [];

    const labels = host.split('.');
    if (host.length > 253 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return [];
    const rootDomain = labels.length >= 2 ? labels.slice(-2).join('.') : host;
    const values = [host, `.${host}`];
    if (rootDomain && rootDomain !== host) {
        values.push(rootDomain, `.${rootDomain}`);
    }
    return Array.from(new Set(values));
}

// NextResponse.cookies keys by name. Append each scope directly so earlier
// Set-Cookie headers survive, including the host-only cookie.
export function appendScopedCookie(headers, request, name, value, options) {
    const attributes = [
        name + '=' + encodeURIComponent(value),
        'Path=' + options.path,
        'SameSite=' + options.sameSite,
    ];
    if (options.httpOnly) attributes.push('HttpOnly');
    if (options.secure) attributes.push('Secure');
    if (Number.isFinite(options.maxAge)) attributes.push('Max-Age=' + options.maxAge);
    if (options.expires) attributes.push('Expires=' + options.expires.toUTCString());

    const cookie = attributes.join('; ');
    headers.append('Set-Cookie', cookie);
    for (const domain of getCandidateCookieDomains(request)) {
        headers.append('Set-Cookie', cookie + '; Domain=' + domain);
    }
}

export async function createSessionToken(payload, options = {}) {
    const secret = options.secret || getSessionSecret();
    const now = Math.floor(Date.now() / 1000);
    const issuedAt = Number.isFinite(options.issuedAt) ? Math.floor(options.issuedAt) : now;
    const ttlSeconds = Number.isFinite(options.ttlSeconds) ? Math.floor(options.ttlSeconds) : SESSION_TTL_SECONDS;
    let expiresAt = Number.isFinite(options.expiresAt) ? Math.floor(options.expiresAt) : issuedAt + ttlSeconds;
    // A user session names its sign-in: `sid` (revocable on logout) and `at`
    // (sign-in time, for the absolute cap). A new sign-in gets fresh ones; a
    // renewal passes the old ones through.
    const sessionClaims = {};
    if (isUserPayload(payload)) {
        const authAt = Number(payload?.at);
        sessionClaims.sid = SESSION_ID_PATTERN.test(String(payload?.sid || '')) ? payload.sid : newSessionId();
        sessionClaims.at = Number.isFinite(authAt) && authAt > 0 ? Math.floor(authAt) : issuedAt;
        expiresAt = Math.min(expiresAt, sessionClaims.at + sessionAbsoluteTimeoutSeconds(payload));
    }
    const payloadLastActivity = Number(payload?.la);
    const lastActivityAt = Number.isFinite(options.lastActivityAt)
        ? Math.floor(options.lastActivityAt)
        : (Number.isFinite(payloadLastActivity) ? Math.floor(payloadLastActivity) : issuedAt);
    const body = {
        ...payload,
        ...sessionClaims,
        iat: issuedAt,
        la: lastActivityAt,
        exp: expiresAt,
    };
    const encodedPayload = toBase64UrlFromString(JSON.stringify(body));
    const signature = await sign(encodedPayload, secret);
    return `${encodedPayload}.${signature}`;
}

export async function verifySessionToken(token, options = {}) {
    if (!token || typeof token !== 'string') return null;
    let secret;
    try {
        secret = options.secret || getSessionSecret();
    } catch {
        return null;
    }
    const [encodedPayload, signature] = token.split('.');
    if (!encodedPayload || !signature) return null;

    const expectedSignature = await sign(encodedPayload, secret);
    if (!secureEqual(expectedSignature, signature)) return null;

    try {
        const payload = JSON.parse(fromBase64UrlToString(encodedPayload));
        const now = Math.floor(Date.now() / 1000);
        if (!payload?.exp || payload.exp < now) return null;
        const uid = Number(payload?.uid || 0);
        const isUserSessionToken = Number.isInteger(uid) && uid > 0;
        if (isUserSessionToken) {
            const lastActivityAt = Number(payload?.la || payload?.iat || 0);
            if (!Number.isFinite(lastActivityAt) || lastActivityAt <= 0) return null;
            if (lastActivityAt + SESSION_IDLE_TIMEOUT_SECONDS < now) return null;
            // Absolute cap from the sign-in; a pre-`at` token counts from its own iat.
            const authAt = Number(payload?.at || payload?.iat || 0);
            if (!Number.isFinite(authAt) || authAt <= 0 || authAt + sessionAbsoluteTimeoutSeconds(payload) < now) return null;
        }
        return payload;
    } catch {
        return null;
    }
}
