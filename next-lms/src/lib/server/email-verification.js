import crypto from 'crypto';
import prisma from '@/lib/prisma';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export function hashVerificationToken(token) {
    return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function createVerificationToken() {
    return crypto.randomBytes(32).toString('base64url');
}

/**
 * Creates the new token first, then supersedes this user's OLDER unused
 * tokens (id < new id). Two autocommit statements instead of one
 * updateMany+create transaction: under parallel registrations that
 * transaction deadlocked on the (user_id, expires_at) index gap locks
 * (QA round 2 F3). "Older than mine" keeps the newest token valid even when
 * two issues for the same user interleave.
 */
export async function issueVerificationToken(userId) {
    const token = createVerificationToken();
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    const created = await prisma.emailVerificationToken.create({
        data: { userId, tokenHash: hashVerificationToken(token), expiresAt },
        select: { id: true },
    });
    await prisma.emailVerificationToken.updateMany({
        where: { userId, usedAt: null, id: { lt: created.id } },
        data: { usedAt: new Date() },
    });
    return { token, expiresAt };
}

/**
 * Consume a verification link. Returns
 *   'ok'      the email is now verified (also for a reused link whose
 *             account is already verified, e.g. a second click);
 *   'expired' a real, unused link past its 24-hour lifetime;
 *   'invalid' unknown, superseded or reused on an unverified account.
 */
export async function verifyEmailToken(token) {
    const tokenHash = hashVerificationToken(token);
    const now = new Date();
    return prisma.$transaction(async (tx) => {
        const record = await tx.emailVerificationToken.findUnique({
            where: { tokenHash },
            select: { id: true, userId: true, expiresAt: true, usedAt: true, user: { select: { emailVerified: true } } },
        });
        if (!record) return 'invalid';
        if (record.usedAt) return record.user?.emailVerified ? 'ok' : 'invalid';
        if (record.expiresAt <= now) return 'expired';
        const consumed = await tx.emailVerificationToken.updateMany({
            where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
            data: { usedAt: now },
        });
        if (consumed.count !== 1) return 'invalid';
        await tx.user.update({ where: { id: record.userId }, data: { emailVerified: true } });
        return 'ok';
    });
}

export async function consumeVerificationToken(token) {
    return (await verifyEmailToken(token)) === 'ok';
}

export function getVerificationUrl(request, token) {
    const configured = String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim();
    try {
        if (!configured) return null;
        return new URL(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, new URL(configured).origin).toString();
    } catch {
        return null;
    }
}
