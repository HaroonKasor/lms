import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import {
    createSessionToken,
    getCandidateCookieDomains,
    getLogoutMarkerCookieOptions,
    getSessionCookieOptions,
    LOGOUT_MARKER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    SESSION_NON_REMEMBER_TTL_SECONDS,
    SESSION_TTL_SECONDS,
} from '@/lib/session';
import { getRequestIp } from '@/lib/server/auth';
import { accountLimiterIp } from '@/lib/request-ip';
import { clearRateLimitKey, takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import {
    ensureDefaultOrganization,
    getUserDisplayName,
    listUserRoleCodes,
    mapRoleCodesToSessionRole,
} from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { recordLoginEvent } from '@/lib/server/login-events';
import { checkLoginBackoff, clearLoginFailures, recordLoginFailure } from '@/lib/server/login-backoff';

const LOGIN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const LOGIN_MAX_ATTEMPTS = 10;
const INVALID_CREDENTIALS_MESSAGE = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';

function invalidCredentials() {
    return codedError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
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

/**
 * POST /api/auth/login - Login a user
 */
export async function POST(request) {
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse.status === 413 ? invalidBodyResponse : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
        const { rememberMe } = body;
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const normalizedUsername = String(username || '').trim().toLowerCase();
        const ip = getRequestIp(request);
        // An unvouched address keys by the account alone (security review M1).
        const limiterKey = `login:${accountLimiterIp(ip)}:${normalizedUsername || 'unknown'}`;

        const rate = takeRateLimitToken({
            key: limiterKey,
            windowMs: LOGIN_WINDOW_MS,
            maxAttempts: LOGIN_MAX_ATTEMPTS,
        });
        if (!rate.allowed) {
            return codedError(429, 'RATE_LIMITED', 'เข้าสู่ระบบผิดหลายครั้งเกินไป กรุณาลองใหม่ภายหลัง', null, { 'Retry-After': String(rate.retryAfterSeconds) });
        }

        if (!username || !password || username.length > 255 || password.length > 1024) {
            return codedError(400, 'CREDENTIALS_REQUIRED', 'กรอกชื่อผู้ใช้หรืออีเมล และรหัสผ่าน');
        }
        // Per-account back-off, whatever the client address (security review M1).
        const backoff = checkLoginBackoff(normalizedUsername);
        if (!backoff.allowed) {
            return codedError(429, 'LOGIN_BACKOFF', 'เข้าสู่ระบบผิดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่', null, { 'Retry-After': String(backoff.retryAfterSeconds) });
        }

        const organizationId = await ensureDefaultOrganization();
        const user = await prisma.user.findFirst({
            where: {
                OR: [{ username }, { email: username }],
                status: 'active',
            },
            include: { profile: true },
        });

        if (!user) {
            // A closed account is only named as closed to someone who knows
            // its password; anyone else gets the generic answer, so the
            // status of an account cannot be probed with a guessed password.
            const closed = await prisma.user.findFirst({ where: { OR: [{ username }, { email: username }], status: { in: ['closed', 'suspended', 'inactive'] }, deletedAt: null }, select: { purgedAt: true, passwordHash: true } });
            if (closed && !closed.purgedAt && closed.passwordHash && await verifyPassword(password, closed.passwordHash)) {
                return codedError(403, 'ACCOUNT_CLOSED', 'บัญชีนี้ถูกปิดแล้ว หากต้องการเปิดใช้อีกครั้ง กรุณาติดต่อผู้ดูแลระบบ');
            }
            recordLoginFailure(normalizedUsername);
            return invalidCredentials();
        }

        const isValidPassword = await verifyPassword(password, user.passwordHash);
        if (!isValidPassword) {
            recordLoginFailure(normalizedUsername);
            return invalidCredentials();
        }

        if (!user.emailVerified) {
            return codedError(403, 'EMAIL_NOT_VERIFIED', 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ');
        }

        await prisma.user.update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
        });
        // Login history is best effort: an audit-storage outage must not turn a
        // successfully verified password into a failed login.
        recordLoginEvent({ userId: user.id, request, provider: 'password' }).catch(() => {});

        const roleCodes = await listUserRoleCodes(user.id, organizationId);
        const role = mapRoleCodesToSessionRole(roleCodes);

        const response = NextResponse.json({
            success: true,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                fullName: getUserDisplayName(user) || user.username,
                role,
                avatar: user.profile?.avatarUrl || null,
            },
        });
        const shouldRemember = Boolean(rememberMe);
        const ttlSeconds = shouldRemember ? SESSION_TTL_SECONDS : SESSION_NON_REMEMBER_TTL_SECONDS;
        const sessionToken = await createSessionToken(
            {
                uid: user.id,
                role,
                tv: user.tokenVersion ?? 0,
                rm: shouldRemember ? 1 : 0,
                mcp: user.mustChangePassword ? 1 : 0,
            },
            { ttlSeconds }
        );
        response.cookies.set(
            SESSION_COOKIE_NAME,
            sessionToken,
            shouldRemember ? getSessionCookieOptions(ttlSeconds) : getSessionCookieOptions(null)
        );
        clearLogoutMarkerCookie(response, request);
        clearRateLimitKey(limiterKey);
        clearLoginFailures(normalizedUsername);
        return response;
    } catch (err) {
        console.error('[auth/login] failed');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
