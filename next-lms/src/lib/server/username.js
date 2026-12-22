import crypto from 'node:crypto';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/**
 * A login name derived from the email's local part plus a random suffix:
 * 3-30 of A-Z a-z 0-9 . _ - (the register username rule). People sign in
 * with their email; this only fills the unique `users.username` column.
 */
export function usernameCandidate(email, randomBytes = crypto.randomBytes) {
    const local = String(email ?? '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const base = (local.length >= 3 ? local : `user${local}`).slice(0, 20);
    const bytes = randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) suffix += ALPHABET[bytes[i] % ALPHABET.length];
    return `${base}-${suffix}`;
}

/** First candidate not already taken, or null after `attempts` collisions. */
export async function generateUniqueUsername(email, db, { attempts = 5, randomBytes = crypto.randomBytes } = {}) {
    for (let i = 0; i < attempts; i += 1) {
        const candidate = usernameCandidate(email, randomBytes);
        const taken = await db.user.findUnique({ where: { username: candidate }, select: { id: true } });
        if (!taken) return candidate;
    }
    return null;
}
