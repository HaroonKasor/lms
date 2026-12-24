// Per-account login back-off (security review M1), independent of the client
// address, so rotating X-Forwarded-For (or many IPs) cannot guess one account.
//
// OWASP Authentication Cheat Sheet ("Account Lockout"; "Login Throttling"):
// lock out after repeated failures, but an attacker can abuse a hard lockout to
// deny service to the real user, so prefer a lockout that expires on its own
// and grows with the failures. Here: failures before FREE_FAILURES are free;
// each failure at or above that threshold makes the account wait 2^(n - FREE_FAILURES) seconds,
// capped at MAX_DELAY_SECONDS, before the next attempt is even checked. The
// counter is forgotten RESET_AFTER_MS after the last failure, and a successful
// sign-in or password reset clears it. Known accounts share a counter across
// all aliases. Unknown identifiers have their own counters. Login returns the
// generic invalid-credentials response when either counter blocks a check.
//
// In-memory per process, like the other limiters (see docs/specs/phase2-account.md).

import { clearRateLimitKey } from './rate-limit';

export const FREE_FAILURES = 5;
export const MAX_DELAY_SECONDS = 15 * 60;
export const RESET_AFTER_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 10000;
// Keep at least one slot available to unknown names so they can still receive
// their own back-off when the resolved-account table is saturated.
const MAX_ACCOUNT_ENTRIES = MAX_ENTRIES - 1;
// Keep separate insertion-ordered tables so unknown names cannot evict resolved
// accounts. Both tables share the same entry budget.
const ACCOUNT_FAILURES = new Map();
const UNKNOWN_FAILURES = new Map();

// The rate limiter has a 10,000-entry LRU. Track its resolved-account login
// keys in the same access order, so a password reset can clear every live key.
const LOGIN_RATE_LIMIT_KEYS = new Map();
const MAX_RATE_LIMIT_KEYS = 10000;

export function trackLoginRateLimitKey(accountKey, limiterKey) {
    if (!accountKey.startsWith('user:')) return;
    LOGIN_RATE_LIMIT_KEYS.delete(limiterKey);
    if (LOGIN_RATE_LIMIT_KEYS.size >= MAX_RATE_LIMIT_KEYS) {
        LOGIN_RATE_LIMIT_KEYS.delete(LOGIN_RATE_LIMIT_KEYS.keys().next().value);
    }
    LOGIN_RATE_LIMIT_KEYS.set(limiterKey, accountKey);
}

export function clearLoginRateLimitKey(limiterKey) {
    LOGIN_RATE_LIMIT_KEYS.delete(limiterKey);
    clearRateLimitKey(limiterKey);
}

export function clearLoginRateLimitKeys(accountKey) {
    for (const [limiterKey, owner] of LOGIN_RATE_LIMIT_KEYS) {
        if (owner === accountKey) clearLoginRateLimitKey(limiterKey);
    }
}

// MySQL resolves username/email aliases (including collation-equivalent
// spellings) before the limiter is consulted. Unknown names use a bounded,
// case- and accent-insensitive fallback in their own namespace.
export function loginAccountKey(username, userId) {
    if (userId != null) return `user:${userId}`;
    const normalized = username.trim().normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').slice(0, 255);
    return `name:${normalized}`;
}

function failureTable(accountKey) {
    return accountKey?.startsWith('user:') ? ACCOUNT_FAILURES : UNKNOWN_FAILURES;
}

function prune(table, nowMs) {
    for (const [key, entry] of table) {
        if (nowMs - entry.lastFailureAt <= RESET_AFTER_MS) break;
        table.delete(key);
    }
}

function delaySeconds(failures) {
    if (failures < FREE_FAILURES) return 0;
    return Math.min(MAX_DELAY_SECONDS, 2 ** (failures - FREE_FAILURES));
}

/** { allowed, retryAfterSeconds } before the password is checked. */
export function checkLoginBackoff(accountKey, nowMs = Date.now()) {
    const entry = failureTable(accountKey).get(accountKey);
    if (!entry || nowMs - entry.lastFailureAt > RESET_AFTER_MS) return { allowed: true, retryAfterSeconds: 0 };
    const waitMs = delaySeconds(entry.failures) * 1000 - (nowMs - entry.lastFailureAt);
    if (waitMs > 0) return { allowed: false, retryAfterSeconds: Math.ceil(waitMs / 1000) };
    // Before the threshold, reserve the remaining free attempts. Afterwards
    // only one password comparison may be in flight when the delay expires.
    if (entry.inFlight >= Math.max(1, FREE_FAILURES - entry.failures)) {
        return { allowed: false, retryAfterSeconds: 1 };
    }
    return { allowed: true, retryAfterSeconds: 0 };
}

function getFailureEntry(accountKey, nowMs) {
    const table = failureTable(accountKey);
    const entry = table.get(accountKey);
    if (entry && nowMs - entry.lastFailureAt <= RESET_AFTER_MS) return entry;
    if (!entry) {
        prune(ACCOUNT_FAILURES, nowMs);
        prune(UNKNOWN_FAILURES, nowMs);
        if (table === ACCOUNT_FAILURES && ACCOUNT_FAILURES.size >= MAX_ACCOUNT_ENTRIES) {
            ACCOUNT_FAILURES.delete(ACCOUNT_FAILURES.keys().next().value);
        } else if (ACCOUNT_FAILURES.size + UNKNOWN_FAILURES.size >= MAX_ENTRIES) {
            UNKNOWN_FAILURES.delete(UNKNOWN_FAILURES.keys().next().value);
        }
    }
    const fresh = { failures: 0, inFlight: 0, lastFailureAt: nowMs };
    table.delete(accountKey);
    table.set(accountKey, fresh);
    return fresh;
}

/** Counts one failed attempt for the account key. */
export function recordLoginFailure(accountKey, nowMs = Date.now()) {
    if (!accountKey) return;
    const table = failureTable(accountKey);
    const entry = getFailureEntry(accountKey, nowMs);
    entry.failures += 1;
    entry.lastFailureAt = nowMs;
    // Reinsert on failure so the oldest failure is first for pruning/eviction.
    table.delete(accountKey);
    table.set(accountKey, entry);
}

/** Atomically check and reserve a password comparison before any await. */
export function reserveLoginAttempt(accountKey, nowMs = Date.now()) {
    const backoff = checkLoginBackoff(accountKey, nowMs);
    if (!backoff.allowed) return backoff;
    const table = failureTable(accountKey);
    const entry = getFailureEntry(accountKey, nowMs);
    entry.inFlight += 1;
    return {
        ...backoff,
        finish(failed) {
            // A reset or successful login may have cleared the entry during
            // verification. Do not recreate or mutate that cleared counter.
            if (table.get(accountKey) !== entry) return;
            entry.inFlight -= 1;
            if (failed) recordLoginFailure(accountKey);
            else if (!entry.failures && !entry.inFlight) table.delete(accountKey);
        },
    };
}

/** A successful sign-in forgets the account's failures. */
export function clearLoginFailures(accountKey) {
    failureTable(accountKey).delete(accountKey);
}

/** Test helper. */
export function resetLoginBackoff() {
    ACCOUNT_FAILURES.clear();
    UNKNOWN_FAILURES.clear();
    LOGIN_RATE_LIMIT_KEYS.clear();
}
