import crypto from 'node:crypto';
import prisma from '@/lib/prisma';

const DEFAULT_TTL_MINUTES = 30;

export async function ensurePasswordResetTable() {
    // No runtime DDL: password_reset_tokens is created by the Prisma migrations (20261114001000_schema_managed_auth_tables).
    return undefined;
}

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken || ''), 'utf8').digest('hex');
}

export async function createPasswordResetToken({ userId, requestedIp, ttlMinutes = DEFAULT_TTL_MINUTES } = {}) {
    const safeUserId = Number(userId);
    if (!Number.isFinite(safeUserId) || safeUserId <= 0) {
        throw new Error('Invalid userId for reset token');
    }

    await ensurePasswordResetTable();

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + Math.max(1, Number(ttlMinutes || DEFAULT_TTL_MINUTES)) * 60 * 1000);

    await prisma.$executeRaw`
        INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
        VALUES (${safeUserId}, ${tokenHash}, ${expiresAt}, ${String(requestedIp || '').slice(0, 64) || null})
    `;

    return { token, expiresAt };
}

export async function consumePasswordResetToken(rawToken) {
    const tokenHash = hashToken(rawToken);
    await ensurePasswordResetTable();

    const rows = await prisma.$queryRaw`
        SELECT id, user_id AS userId
        FROM password_reset_tokens
        WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > NOW()
        LIMIT 1
    `;

    const record = Array.isArray(rows) ? rows[0] : null;
    if (!record) return null;

    const affected = await prisma.$executeRaw`
        UPDATE password_reset_tokens
        SET used_at = NOW()
        WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > NOW()
    `;
    if (affected !== 1) return null;

    return {
        id: Number(record.id),
        userId: Number(record.userId),
    };
}

export async function cleanupPasswordResetTokens(userId) {
    const safeUserId = Number(userId);
    if (!Number.isFinite(safeUserId) || safeUserId <= 0) return;

    await ensurePasswordResetTable();
    await prisma.$executeRaw`
        DELETE FROM password_reset_tokens
        WHERE user_id = ${safeUserId} OR expires_at < NOW()
    `;
}
