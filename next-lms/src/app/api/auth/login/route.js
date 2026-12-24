import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import {
    createSessionToken,
    appendScopedCookie,
    getLogoutMarkerCookieOptions,
    getSessionCookieOptions,
    LOGOUT_MARKER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    SESSION_NON_REMEMBER_TTL_SECONDS,
    SESSION_TTL_SECONDS,
} from '@/lib/session';
import { getRequestIp } from '@/lib/server/auth';
import { accountLimiterIp, loginLimiterIp } from '@/lib/request-ip';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import {
    ensureDefaultOrganization,
    getUserDisplayName,
    listUserRoleCodes,
    mapRoleCodesToSessionRole,
} from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { recordLoginEvent } from '@/lib/server/login-events';
import { clearLoginFailures, clearLoginRateLimitKey, loginAccountKey, reserveLoginAttempt, trackLoginRateLimitKey } from '@/lib/server/login-backoff';

const LOGIN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const LOGIN_MAX_ATTEMPTS = 10;
const CLIENT_LOGIN_RATE = { windowMs: 60_000, maxAttempts: 30, refundable: true };
const MAX_PASSWORD_CHECKS_IN_FLIGHT = 8;
const PASSWORD_CHECK_WAIT_MS = 1500;
const MAX_WAITING_PASSWORD_CHECKS = 128;
let passwordChecksInFlight = 0;
const passwordCheckWaiters = new Set();
const INVALID_CREDENTIALS_MESSAGE = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”';

function acquirePasswordCheck() {
    if (passwordChecksInFlight < MAX_PASSWORD_CHECKS_IN_FLIGHT) {
        passwordChecksInFlight += 1;
        return true;
    }
    if (passwordCheckWaiters.size >= MAX_WAITING_PASSWORD_CHECKS) return false;
    return new Promise((resolve) => {
        const enter = () => {
            clearTimeout(timeout);
            resolve(true);
        };
        const timeout = setTimeout(() => {
            passwordCheckWaiters.delete(enter);
            resolve(false);
        }, PASSWORD_CHECK_WAIT_MS);
        passwordCheckWaiters.add(enter);
    });
}

function releasePasswordCheck() {
    const next = passwordCheckWaiters.values().next().value;
    if (next) {
        passwordCheckWaiters.delete(next);
        next();
    } else {
        passwordChecksInFlight -= 1;
    }
}

function invalidCredentials() {
    return codedError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
}

function rateLimited(retryAfterSeconds) {
    return codedError(429, 'RATE_LIMITED', 'มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่', null, {
        'Retry-After': String(retryAfterSeconds),
    });
}

/**
 * POST /api/auth/login - Login a user
 */
export async function POST(request) {
    let finishAttempt;
    let refundClientAttempt;
    let failed = false;
    try {
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse.status === 413 ? invalidBodyResponse : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
        const { rememberMe } = body;
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!username || !password || username.length > 255 || password.length > 1024) {
            return codedError(400, 'CREDENTIALS_REQUIRED', 'กรอกชื่อผู้ใช้หรืออีเมล และรหัสผ่าน');
        }

        const clientIp = getRequestIp(request);
        const clientRate = takeRateLimitToken({ key: 'login-ip:' + loginLimiterIp(clientIp), ...CLIENT_LOGIN_RATE });
        if (!clientRate.allowed) return rateLimited(clientRate.retryAfterSeconds);
        refundClientAttempt = clientRate.refund;

        const account = await prisma.user.findFirst({
            where: {
                OR: [{ username }, { email: username }],
                AND: [{
                    OR: [
                        { status: 'active' },
                        { status: { in: ['closed', 'suspended', 'inactive'] }, deletedAt: null },
                    ],
                }],
            },
            // Prefer an active match if one account's username is another's
            // email. The MySQL status enum orders active first.
            orderBy: { status: 'asc' },
            select: {
                id: true,
                username: true,
                email: true,
                passwordHash: true,
                status: true,
                purgedAt: true,
                emailVerified: true,
                tokenVersion: true,
                mustChangePassword: true,
                profile: { select: { firstName: true, lastName: true, avatarUrl: true } },
            },
        });
        const user = account?.status === 'active' ? account : null;
        const closed = user ? null : account;


        const accountKey = loginAccountKey(username, account?.id);
        const limiterKey = ['login', loginLimiterIp(accountLimiterIp(clientIp)), accountKey].join(':');
        const closedHash = closed && !closed.purgedAt ? closed.passwordHash : null;
        // Real and dummy comparisons share the same process-wide queue.
        if (!await acquirePasswordCheck()) return rateLimited(1);
        let matches;
        try {
            const rate = takeRateLimitToken({
                key: limiterKey,
                windowMs: LOGIN_WINDOW_MS,
                maxAttempts: LOGIN_MAX_ATTEMPTS,
            });
            trackLoginRateLimitKey(accountKey, limiterKey);
            const backoff = rate.allowed && reserveLoginAttempt(accountKey);
            finishAttempt = backoff?.finish;

            // Blocked, unknown and purged accounts do one dummy comparison.
            matches = await verifyPassword(password, backoff?.allowed ? user?.passwordHash ?? closedHash : null);
            if (!backoff?.allowed) {
                failed = true;
                return invalidCredentials();
            }
        } finally {
            releasePasswordCheck();
        }
        if (matches && (user || closedHash)) {
            refundClientAttempt?.();
            refundClientAttempt = undefined;
        }
        if (closedHash && matches) {
            return codedError(403, 'ACCOUNT_CLOSED', 'บัญชีนี้ถูกปิดแล้ว หากต้องการเปิดใช้อีกครั้ง กรุณาติดต่อผู้ดูแลระบบ');
        }
        if (!user || !matches) {
            failed = true;
            return invalidCredentials();
        }

        if (!user.emailVerified) {
            return codedError(403, 'EMAIL_NOT_VERIFIED', 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ');
        }

        const organizationId = await ensureDefaultOrganization();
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
        appendScopedCookie(response.headers, request, LOGOUT_MARKER_COOKIE_NAME, '', {
            ...getLogoutMarkerCookieOptions(0),
            expires: new Date(0),
        });
        clearLoginRateLimitKey(limiterKey);
        clearLoginFailures(accountKey);
        return response;
    } catch {
        console.error('[auth/login] failed');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    } finally {
        finishAttempt?.(failed);
        if (!failed) refundClientAttempt?.();
    }
}
