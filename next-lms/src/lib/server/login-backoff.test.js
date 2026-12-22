/** @jest-environment node */
// Security review M1: per-account back-off that does not depend on the client address.
import { FREE_FAILURES, MAX_DELAY_SECONDS, RESET_AFTER_MS, checkLoginBackoff, clearLoginFailures, recordLoginFailure, resetLoginBackoff } from './login-backoff';

beforeEach(() => resetLoginBackoff());

test('the first failures are free; later ones double the wait, capped', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < FREE_FAILURES - 1; i += 1) recordLoginFailure('qa-bf-victim', t0);
    expect(checkLoginBackoff('qa-bf-victim', t0).allowed).toBe(true);
    recordLoginFailure('qa-bf-victim', t0); // 5th failure
    expect(checkLoginBackoff('qa-bf-victim', t0)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(checkLoginBackoff('qa-bf-victim', t0 + 1000).allowed).toBe(true);
    recordLoginFailure('qa-bf-victim', t0 + 1000); // 6th: 2 s
    expect(checkLoginBackoff('qa-bf-victim', t0 + 1000).retryAfterSeconds).toBe(2);
    for (let i = 0; i < 30; i += 1) recordLoginFailure('qa-bf-victim', t0 + 2000);
    expect(checkLoginBackoff('qa-bf-victim', t0 + 2000).retryAfterSeconds).toBe(MAX_DELAY_SECONDS);
});

test('the account name is the key (case-insensitive), whatever IP the attempts use', () => {
    for (let i = 0; i < FREE_FAILURES; i += 1) recordLoginFailure(i % 2 ? 'QA-BF-Victim' : ' qa-bf-victim ', 0);
    expect(checkLoginBackoff('qa-bf-victim', 0).allowed).toBe(false);
    expect(checkLoginBackoff('qa-bf-other', 0).allowed).toBe(true);
});

test('the lock expires on its own and a successful sign-in clears it (no permanent DoS)', () => {
    for (let i = 0; i < FREE_FAILURES + 10; i += 1) recordLoginFailure('qa-bf-victim', 0);
    expect(checkLoginBackoff('qa-bf-victim', MAX_DELAY_SECONDS * 1000 + 1).allowed).toBe(true);
    expect(checkLoginBackoff('qa-bf-victim', RESET_AFTER_MS + 1).allowed).toBe(true);
    clearLoginFailures('qa-bf-victim');
    expect(checkLoginBackoff('qa-bf-victim', 1).allowed).toBe(true);
});
