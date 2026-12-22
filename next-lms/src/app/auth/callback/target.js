import { postAuthNext } from '@/components/auth/safeNext';

/**
 * Where the Google sign-in callback sends the user: a validated same-site
 * `next` (never "/\evil.com", "//host", a scheme URL or an auth page),
 * otherwise the role's home.
 */
export function callbackTarget(next, role) {
    const safe = postAuthNext(next);
    if (safe) return safe;
    const r = String(role || '').toLowerCase();
    return r === 'admin' || r === 'instructor' ? '/admin-dashboard' : '/dashboard';
}

/** The validated next alone (or ''), for the error redirect back to /login. */
export function callbackNext(next) {
    return postAuthNext(next) || '';
}
