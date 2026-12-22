// Server-side logout (P7-BUG-001 / security review M2).
//
// Decision: logout ends THIS sign-in only (OWASP Session Management Cheat
// Sheet, "Manual Session Expiration": the session must be invalidated on the
// server, and all session IDs of the same logical session revoked together;
// simultaneous sessions are an application decision, here allowed). Every
// token of one sign-in shares its `sid`, also across /api/auth/touch renewals,
// so revoking the sid revokes them all. "Sign out everywhere" stays the
// tokenVersion bump (password change, role/status change). A token minted
// before `sid` existed cannot be named, so its logout bumps tokenVersion.
//
// Raw SQL keeps this working on a Prisma client generated before the table.
import prisma from '@/lib/prisma';
import { SESSION_ID_PATTERN, sessionAbsoluteTimeoutSeconds } from '@/lib/session';

const validSid = (sid) => SESSION_ID_PATTERN.test(String(sid || ''));

/** True when this sign-in was logged out. */
export async function isSessionRevoked(sid, db = prisma) {
    if (!validSid(sid)) return false;
    const rows = await db.$queryRaw`SELECT 1 AS hit FROM revoked_sessions WHERE sid = ${String(sid)} LIMIT 1`;
    return Array.isArray(rows) && rows.length > 0;
}

/**
 * Ends the session a verified payload belongs to. Returns
 * { scope: 'session' | 'all' } for the audit entry.
 */
export async function revokeSessionPayload(payload, db = prisma) {
    const userId = Number(payload?.uid);
    if (!Number.isSafeInteger(userId) || userId <= 0) return { scope: 'none' };
    if (!validSid(payload?.sid)) {
        await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } }, select: { id: true } });
        return { scope: 'all' };
    }
    // Keep the row until no token of this sign-in can still be valid.
    const authAt = Number(payload.at || payload.iat || 0);
    const until = Math.max(Number(payload.exp) || 0, authAt + sessionAbsoluteTimeoutSeconds(payload));
    const expiresAt = new Date(until * 1000);
    await db.$executeRaw`INSERT IGNORE INTO revoked_sessions (sid, user_id, expires_at) VALUES (${String(payload.sid)}, ${userId}, ${expiresAt})`;
    // Housekeeping, bounded: rows past their expiry can never match a live token.
    // The cutoff is bound like expires_at itself (no server-timezone NOW()).
    await db.$executeRaw`DELETE FROM revoked_sessions WHERE expires_at < ${new Date()} LIMIT 200`;
    return { scope: 'session' };
}
