import { createSessionToken, verifySessionToken } from '@/lib/session';
import { authoringError } from './rules';

/** Returns the environment-provided signing key used exclusively for round QR links. */
export function getRoundQrSigningSecret() {
    const secret = String(process.env.ROUND_QR_SIGNING_SECRET || '').trim();
    if (secret.length < 32) {
        throw authoringError(
            'ROUND_QR_SIGNING_SECRET_MISSING',
            'Round QR signing is not configured.'
        );
    }
    return secret;
}

/** Uses the bounded environment TTL for newly generated round QR links. */
export function roundQrTtlSeconds() {
    const hours = Number(process.env.ROUND_QR_TTL_HOURS || 168);
    const safeHours = Number.isFinite(hours) ? hours : 168;
    return Math.max(1, Math.min(24 * 365, safeHours)) * 60 * 60;
}

/** Signs a short-lived link token with the dedicated QR secret. */
export function createRoundQrToken(payload) {
    return createSessionToken(payload, {
        secret: getRoundQrSigningSecret(),
        ttlSeconds: roundQrTtlSeconds(),
    });
}

/** Verifies a dedicated round QR link token. */
export function verifyRoundQrToken(token) {
    return verifySessionToken(token, { secret: getRoundQrSigningSecret() });
}
