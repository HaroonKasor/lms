/** @jest-environment node */

let takeRateLimitToken;
let clearRateLimitKey;

beforeEach(() => {
    jest.resetModules();
    ({ takeRateLimitToken, clearRateLimitKey } = require('./rate-limit'));
});

const take = (key, nowMs = 100_000) => takeRateLimitToken({ key, nowMs, windowMs: 60_000, maxAttempts: 1 });

test('new identities retain independent counters when the table is full', () => {
    for (let i = 0; i < 10_000; i += 1) expect(take(`key:${i}`).allowed).toBe(true);
    expect(take('key:10000').allowed).toBe(true);
    expect(take('key:10000').allowed).toBe(false);
    expect(take('key:10001').allowed).toBe(true);
    expect(take('key:10001').allowed).toBe(false);
    expect(take('key:9999').allowed).toBe(false);
    // Two newcomers displace the two oldest counters and keep the map bounded.
    expect(take('key:0').allowed).toBe(true);
    expect(take('key:1').allowed).toBe(true);
    expect(take('key:2').allowed).toBe(true);
});

test('a denied access refreshes LRU order without increasing its lifetime', () => {
    for (let i = 0; i < 10_000; i += 1) take(`key:${i}`);
    expect(take('key:0', 110_000)).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 50 });
    expect(take('new', 111_000).allowed).toBe(true);
    expect(take('key:0', 112_000)).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 48 });
    expect(take('key:1', 112_000).allowed).toBe(true);
    expect(take('key:0', 160_000).allowed).toBe(true);
});

test('clearing and expiration restore only the relevant counters', () => {
    expect(take('a').allowed).toBe(true);
    expect(take('b', 110_000).allowed).toBe(true);
    clearRateLimitKey('a');
    expect(take('a', 120_000).allowed).toBe(true);
    expect(take('b', 120_000).allowed).toBe(false);
    expect(take('b', 170_000).allowed).toBe(true);
    expect(take('a', 170_000).allowed).toBe(false);
});

test('arbitrary public keys cannot evict login IP, login account or reset counters', () => {
    const keys = [
        'login-ip:192.0.2.10', 'login:direct:id:42', 'forgot-password:direct:test@example.test',
        'api:/api/auth/login:192.0.2.10', 'api:/api/auth/reset-password:192.0.2.10',
    ];
    for (const key of keys) expect(take(key).allowed).toBe(true);
    for (let i = 0; i <= 10_000; i += 1) take(`register-existing:name${i}@example.test`);
    for (const key of keys) {
        expect(take(key).allowed).toBe(false);
        clearRateLimitKey(key);
        expect(take(key).allowed).toBe(true);
    }
});

test('reservation refunds apply once and only to the original bucket', () => {
    const key = 'login-ip:192.0.2.10';
    const reserve = (nowMs) => takeRateLimitToken({ key, nowMs, windowMs: 100, maxAttempts: 2, refundable: true });
    const past = reserve(100_000);
    const current = reserve(100_100);
    past.refund();
    const other = reserve(100_100);
    expect(other.allowed).toBe(true);
    expect(reserve(100_100).allowed).toBe(false);
    current.refund();
    current.refund();
    expect(reserve(100_100).allowed).toBe(true);
    expect(reserve(100_100).allowed).toBe(false);
});
