// Per-account login back-off (security review M1), independent of the client
// address, so rotating X-Forwarded-For (or many IPs) cannot guess one account.
//
// OWASP Authentication Cheat Sheet ("Account Lockout"; "Login Throttling"):
// lock out after repeated failures, but an attacker can abuse a hard lockout to
// deny service to the real user, so prefer a lockout that expires on its own
// and grows with the failures. Here: the first FREE_FAILURES failures are free;
// each later failure makes the account wait 2^(n - FREE_FAILURES) seconds,
// capped at MAX_DELAY_SECONDS, before the next attempt is even checked. The
// counter is forgotten RESET_AFTER_MS after the last failure, and a successful
// sign-in clears it. Unknown usernames are throttled exactly like real ones,
// so the answer does not reveal whether an account exists.
//
// In-memory per process, like the other limiters (see docs/specs/phase2-account.md).

export const FREE_FAILURES = 5;
export const MAX_DELAY_SECONDS = 15 * 60;
export const RESET_AFTER_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 10000;
const OVERFLOW_KEY = '__login-backoff-overflow__';

const FAILURES = new Map();

const keyOf = (username) => String(username || '').trim().toLowerCase().slice(0, 255);

function prune(nowMs) {
    for (const [key, entry] of FAILURES) if (nowMs - entry.lastFailureAt > RESET_AFTER_MS) FAILURES.delete(key);
}

function delaySeconds(failures) {
    if (failures < FREE_FAILURES) return 0;
    return Math.min(MAX_DELAY_SECONDS, 2 ** (failures - FREE_FAILURES));
}

/** { allowed, retryAfterSeconds } before the password is checked. */
export function checkLoginBackoff(username, nowMs = Date.now()) {
    // A name not tracked while the table is full shares the overflow counter
    // (filling the table first cannot exempt a victim's account).
    const entry = FAILURES.get(keyOf(username)) || (FAILURES.size >= MAX_ENTRIES ? FAILURES.get(OVERFLOW_KEY) : null);
    if (!entry || nowMs - entry.lastFailureAt > RESET_AFTER_MS) return { allowed: true, retryAfterSeconds: 0 };
    const waitMs = delaySeconds(entry.failures) * 1000 - (nowMs - entry.lastFailureAt);
    return waitMs > 0 ? { allowed: false, retryAfterSeconds: Math.ceil(waitMs / 1000) } : { allowed: true, retryAfterSeconds: 0 };
}

/** Counts one failed attempt for the account name. */
export function recordLoginFailure(username, nowMs = Date.now()) {
    let key = keyOf(username);
    if (!key) return;
    if (!FAILURES.has(key) && FAILURES.size >= MAX_ENTRIES) {
        prune(nowMs);
        // Never evict a live victim's counter; new names share one bucket.
        if (FAILURES.size >= MAX_ENTRIES) key = OVERFLOW_KEY;
    }
    const entry = FAILURES.get(key);
    const fresh = !entry || nowMs - entry.lastFailureAt > RESET_AFTER_MS;
    FAILURES.set(key, { failures: fresh ? 1 : entry.failures + 1, lastFailureAt: nowMs });
}

/** A successful sign-in forgets the account's failures. */
export function clearLoginFailures(username) {
    FAILURES.delete(keyOf(username));
}

/** Test helper. */
export function resetLoginBackoff() {
    FAILURES.clear();
}
