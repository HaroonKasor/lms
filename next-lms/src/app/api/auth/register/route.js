import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
import {
    getCandidateCookieDomains,
    getSessionCookieOptions,
    SESSION_COOKIE_NAME,
} from '@/lib/session';
import { readJsonBody } from '@/lib/server/request-validation';
import {
    ensureDefaultOrganization,
    ensureUserRole,
    getUserDisplayName,
} from '@/lib/server/enterprise-context';
import { createNotification } from '@/lib/server/notifications';
import { hasMailConfig, sendAccountExistsEmail, sendEmailVerificationEmail } from '@/lib/server/mailer';
import { sanitizeRegisterInput, validateRegisterInput } from '@/lib/validation/register';
import { getVerificationUrl, issueVerificationToken } from '@/lib/server/email-verification';
import { codedError } from '@/lib/server/api-errors';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { generateUniqueUsername } from '@/lib/server/username';
import { withDeadlockRetry } from '@/lib/server/db-retry';

// Mail to one address at most this often from register (the proxy separately
// limits register calls per IP).
const EXISTING_MAIL_WINDOW_MS = 60 * 60 * 1000;
const EXISTING_MAIL_MAX = 3;

function splitName(fullName) {
    const value = String(fullName || '').trim();
    if (!value) return { firstName: null, lastName: null };
    const parts = value.split(/\s+/);
    const firstName = parts.shift() || null;
    const lastName = parts.length ? parts.join(' ') : null;
    return { firstName, lastName };
}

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

/** The one success body, for a new account AND for an email that already has one. */
function acceptedResponse(request) {
    const response = NextResponse.json({ success: true, verificationRequired: true });
    clearSessionCookie(response, request);
    return response;
}

function appOrigin() {
    try {
        const configured = String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim();
        return configured ? new URL(configured).origin : null;
    } catch {
        return null;
    }
}

/**
 * The email already has an account: tell the mailbox owner instead of the
 * caller. Unverified accounts get a fresh verification link; active verified
 * accounts get "คุณมีบัญชีอยู่แล้ว"; closed or deleted accounts get nothing.
 */
async function notifyExistingAccount(request, email) {
    const rate = takeRateLimitToken({ key: `register-existing:${email}`, windowMs: EXISTING_MAIL_WINDOW_MS, maxAttempts: EXISTING_MAIL_MAX });
    if (!rate.allowed || !hasMailConfig()) return;
    const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, username: true, status: true, deletedAt: true, emailVerified: true, profile: { select: { firstName: true, lastName: true } } },
    });
    if (!user || user.status !== 'active' || user.deletedAt) return;
    const name = getUserDisplayName(user) || user.username;
    if (!user.emailVerified) {
        const { token } = await issueVerificationToken(user.id);
        await sendEmailVerificationEmail({ to: user.email, name, verificationUrl: getVerificationUrl(request, token) });
        return;
    }
    const origin = appOrigin();
    if (!origin) return;
    await sendAccountExistsEmail({ to: user.email, name, loginUrl: `${origin}/login`, resetUrl: `${origin}/forgot-password` });
}

// QA round 2 F2: every accepted response (new account or existing email) is
// held to the same minimum time, and the slow mail/token work runs after the
// response, so timing does not reveal whether an email is registered.
function registerMinResponseMs() {
    const value = Number(process.env.REGISTER_MIN_RESPONSE_MS);
    return Number.isFinite(value) && value >= 0 ? value : 700;
}

async function holdUntilFloor(startedAt) {
    const wait = startedAt + registerMinResponseMs() - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

const STRING_FIELDS = ['username', 'email', 'password', 'fullName', 'phone'];

function isUniqueViolation(error, column) {
    if (error?.code !== 'P2002') return false;
    const target = error?.meta?.target;
    const text = Array.isArray(target) ? target.join(',') : String(target || error?.message || '');
    return text.includes(column);
}

/**
 * Creates the account, then its verification token, email and welcome
 * notification. Runs after the response (QA round 5 R5-6), so a failure here
 * is logged, not returned: the person can register again (the email is still
 * free) or ask for a new verification email.
 */
async function createAccount({ request, email, username, hashedPassword, firstName, lastName, phone, organizationId }) {
    let user;
    try {
        user = await withDeadlockRetry(() => prisma.$transaction(async (tx) => {
            const created = await tx.user.create({
                data: {
                    username,
                    email,
                    passwordHash: hashedPassword,
                    passwordSetAt: new Date(),
                    status: 'active',
                    emailVerified: false,
                    profile: {
                        create: {
                            firstName,
                            lastName,
                            phone: phone || null,
                        },
                    },
                },
                select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true } } },
            });

            await ensureUserRole(tx, {
                organizationId,
                userId: created.id,
                roleCode: 'LEARNER',
            });

            return created;
        }));
    } catch (error) {
        // A concurrent registration won the race for this email: treat it as
        // an existing account. A lost username race only logs (the response
        // has already been sent); registering again picks another name.
        if (isUniqueViolation(error, 'email')) return notifyExistingAccount(request, email);
        throw error;
    }

    // The verification token (stored as a hash, retried on deadlock) and its
    // email. Resend covers a failure.
    const verification = withDeadlockRetry(() => issueVerificationToken(user.id))
        .then(({ token }) => {
            if (!hasMailConfig()) {
                console.warn('[auth/register] email service not configured, verification email skipped');
                return null;
            }
            return sendEmailVerificationEmail({
                to: user.email,
                name: getUserDisplayName(user) || user.username,
                verificationUrl: getVerificationUrl(request, token),
            });
        })
        .catch(() => {
            // Do not log recipient or token. Resend is available to the user.
            console.error('[auth/register] verification token/email failed');
        });

    // Best-effort in-app welcome notification.
    const welcome = createNotification({
        organizationId,
        type: 'WELCOME_USER',
        title: 'Welcome to SkillUp',
        message: `Hi ${getUserDisplayName(user) || user.username}, your account is ready. Start your first course now.`,
        payload: {
            actionUrl: '/courses',
            category: 'SYSTEM',
            severity: 'info',
        },
        recipientUserIds: [Number(user.id)],
        createdBy: Number(user.id),
    }).catch(() => {
        console.error('[auth/register] welcome notification failed');
    });
    await Promise.all([verification, welcome]);
    return user;
}

/**
 * POST /api/auth/register { email, password, fullName?, phone?, username? }.
 * `username` is optional: when missing a unique one is generated. A duplicate
 * email gets exactly the same success response as a new account (no account
 * enumeration); the existing address is emailed instead.
 */
export async function POST(request) {
    try {
        const startedAt = Date.now();
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse.status === 413 ? invalidBodyResponse : codedError(invalidBodyResponse.status, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
        // Strict types (QA round 2 F17): ["abc"] must not be coerced to "abc".
        for (const field of STRING_FIELDS) {
            if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') {
                return codedError(400, `INVALID_${field === 'fullName' ? 'FULL_NAME' : field.toUpperCase()}`, 'รูปแบบข้อมูลไม่ถูกต้อง', field);
            }
        }
        const { username: requestedUsername, email, password, fullName, phone } = sanitizeRegisterInput(body);

        const validation = validateRegisterInput({ username: requestedUsername, email, password, fullName, phone });
        if (!validation.valid) return codedError(400, validation.code, validation.message, validation.field);

        // Hash first on every path so a duplicate email costs the same time.
        const hashedPassword = await hashPassword(password);

        // OWASP Authentication Cheat Sheet ("Authentication and Error Messages"):
        // run the same steps whether or not the email already has an account,
        // with no quick exit (QA round 5 R5-6). Every step up to the response is
        // shared; the one step that differs (creating the account, or mailing
        // the existing owner) starts here and finishes after the response on
        // both paths, so its duration never reaches the caller.
        const emailOwner = await prisma.user.findUnique({ where: { email }, select: { id: true } });

        let username = requestedUsername;
        if (username) {
            const taken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
            if (taken) return codedError(409, 'USERNAME_TAKEN', 'ชื่อผู้ใช้นี้ถูกใช้แล้ว', 'username');
        } else {
            username = await generateUniqueUsername(email, prisma);
            if (!username) return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
        }

        const { firstName, lastName } = splitName(fullName || username);
        const organizationId = await ensureDefaultOrganization();

        const work = emailOwner
            ? notifyExistingAccount(request, email)
            : createAccount({ request, email, username, hashedPassword, firstName, lastName, phone, organizationId });
        work.catch(() => {
            // Do not log the address or any token.
            console.error('[auth/register] account step failed');
        });

        await holdUntilFloor(startedAt);
        return acceptedResponse(request);
    } catch {
        console.error('[auth/register] failed');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
