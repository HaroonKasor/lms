/** @jest-environment node */
// Security review M1: per-account back-off that does not depend on the client address.
import { FREE_FAILURES, MAX_DELAY_SECONDS, RESET_AFTER_MS, checkLoginBackoff, clearLoginFailures, loginAccountKey, recordLoginFailure, reserveLoginAttempt, resetLoginBackoff, trackLoginRateLimitKey, clearLoginRateLimitKeys } from './login-backoff';

import { takeRateLimitToken } from './rate-limit';

const account = loginAccountKey('qa-cxf-victim', 7);

beforeEach(() => resetLoginBackoff());

test('the first failures are free; later ones double the wait, capped', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < FREE_FAILURES - 1; i += 1) recordLoginFailure(account, t0);
    expect(checkLoginBackoff(account, t0).allowed).toBe(true);
    recordLoginFailure(account, t0); // 5th failure
    expect(checkLoginBackoff(account, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(account, t0 + 1000).allowed).toBe(true);
    recordLoginFailure(account, t0 + 1000); // 6th: 2 s
    expect(checkLoginBackoff(account, t0 + 1000).retryAfterSeconds).toBe(2);
    for (let i = 0; i < 30; i += 1) recordLoginFailure(account, t0 + 2000);
    expect(checkLoginBackoff(account, t0 + 2000).retryAfterSeconds).toBe(MAX_DELAY_SECONDS);
});

test('in-flight attempts share the free budget and allow only one retry after back-off', () => {
    const t0 = Date.now();
    const attempts = Array.from({ length: FREE_FAILURES }, () => reserveLoginAttempt(account, t0));
    expect(attempts.every((attempt) => attempt.allowed)).toBe(true);
    expect(reserveLoginAttempt(account, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    for (const attempt of attempts) attempt.finish(true);
    const retryAt = Date.now() + 1000;
    const retry = reserveLoginAttempt(account, retryAt);
    expect(retry.allowed).toBe(true);
    expect(reserveLoginAttempt(account, retryAt)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    retry.finish(false);
    expect(reserveLoginAttempt(account, retryAt).allowed).toBe(true);
});

test('a reservation finishing after a password reset cannot restore the cleared lock', () => {
    const attempt = reserveLoginAttempt(account);
    clearLoginFailures(account);
    const fresh = reserveLoginAttempt(account);
    attempt.finish(true);
    fresh.finish(false);
    for (let i = 0; i < FREE_FAILURES; i += 1) {
        expect(reserveLoginAttempt(account).allowed).toBe(true);
    }
});

test('reset clears exhausted login rate buckets for all tracked IPs of one account', () => {
    const keys = ['login:direct:user:7', 'login:198.51.100.230:user:7', 'login:198.51.100.231:user:8'];
    const owners = [account, account, loginAccountKey('', 8)];
    const take = (key) => takeRateLimitToken({ key, maxAttempts: 1 });
    keys.forEach((key, i) => {
        expect(take(key).allowed).toBe(true);
        trackLoginRateLimitKey(owners[i], key);
        expect(take(key).allowed).toBe(false);
    });
    clearLoginRateLimitKeys(account);
    expect(take(keys[0]).allowed).toBe(true);
    expect(take(keys[1]).allowed).toBe(true);
    expect(take(keys[2]).allowed).toBe(false);
});

test('resolved user IDs are the account key independently of their identifiers', () => {
    const aliases = ['qa-cxf-victim', 'QÁ-CXF-VICTIM', 'qa-cxf-victim@example.test'];
    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(loginAccountKey(aliases[i % aliases.length], 7), 0);
    expect(checkLoginBackoff(account, 0).allowed).toBe(false);
    expect(checkLoginBackoff(loginAccountKey('qa-cxf-victim', 8), 0).allowed).toBe(true);
    expect(checkLoginBackoff(loginAccountKey('user:7'), 0).allowed).toBe(true);
});

test('unknown identifiers use a case-, accent- and compatibility-normalized fallback', () => {
    const aliases = ['qa-cxf-unknown', 'QÁ-CXF-UNKNOWN', ' qa-cxf-unknówn ', 'qa-cxf-unkno\u0301wn', 'ｑａ-cxf-unknown'];
    for (const alias of aliases) recordLoginFailure(loginAccountKey(alias), 0);
    expect(checkLoginBackoff(loginAccountKey('qa-cxf-unknown'), 0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(loginAccountKey('qa-cxf-other'), 0).allowed).toBe(true);
});

test('the lock expires on its own and a successful sign-in clears it (no permanent DoS)', () => {
    for (let i = 0; i < FREE_FAILURES + 10; i += 1) recordLoginFailure(account, 0);
    expect(checkLoginBackoff(account, MAX_DELAY_SECONDS * 1000 + 1).allowed).toBe(true);
    expect(checkLoginBackoff(account, RESET_AFTER_MS + 1).allowed).toBe(true);
    clearLoginFailures(account);
    expect(checkLoginBackoff(account, 1).allowed).toBe(true);
});

test('unknown-name overflow preserves real account locks and bounds the table', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(account, t0);
    const names = Array.from({ length: 10_020 }, (_, i) => loginAccountKey(`spray-${i}`));
    for (const key of names) {
        for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(key, t0);
    }

    const untouched = loginAccountKey('qa-cxq-untouched', 8);
    expect(checkLoginBackoff(untouched, t0)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(checkLoginBackoff(account, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(names[0], t0).allowed).toBe(true);
    expect(checkLoginBackoff(names.at(-1), t0).allowed).toBe(false);
    expect(names.filter((key) => !checkLoginBackoff(key, t0).allowed)).toHaveLength(9_999);

    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(untouched, t0);
    expect(checkLoginBackoff(untouched, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(account, t0).allowed).toBe(false);
    expect(names.filter((key) => !checkLoginBackoff(key, t0).allowed)).toHaveLength(9_998);
});

test('a full table of resolved accounts is protected from unknown-name churn', () => {
    const t0 = 1_000_000;
    const accounts = Array.from({ length: 9_999 }, (_, i) => loginAccountKey('', i + 1));
    for (const key of accounts) {
        for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(key, t0);
    }
    for (let i = 0; i < 10; i += 1) recordLoginFailure(loginAccountKey(`unknown-${i}`), t0);
    const unknown = loginAccountKey('unknown-repeat');
    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(unknown, t0);
    expect(checkLoginBackoff(unknown, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(accounts.every((key) => !checkLoginBackoff(key, t0).allowed)).toBe(true);

    const nextAccount = loginAccountKey('', 10_000);
    expect(checkLoginBackoff(nextAccount, t0).allowed).toBe(true);
    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(nextAccount, t0);
    expect(checkLoginBackoff(nextAccount, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(unknown, t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff(accounts[0], t0).allowed).toBe(true);
    expect(accounts.filter((key) => !checkLoginBackoff(key, t0).allowed)).toHaveLength(9_998);
});
