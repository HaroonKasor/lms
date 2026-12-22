/** @jest-environment node */
// Security review M1: X-Forwarded-For is trusted only when TRUSTED_PROXY_HOPS says so.
import { accountLimiterIp, getTrustedRequestIp, isTrustedClientIp } from './request-ip';

const req = (headers) => ({ headers: new Headers(headers) });
const ORIGINAL = { ...process.env };

afterEach(() => {
    process.env = { ...ORIGINAL };
});

test('default (no trusted proxy): the key is marked untrusted, per claimed address, never one global bucket', () => {
    delete process.env.TRUSTED_PROXY_HOPS;
    // Next fills X-Forwarded-For with the socket address when the client sent none.
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '192.0.2.10' }))).toBe('untrusted:192.0.2.10');
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '192.0.2.11' }))).toBe('untrusted:192.0.2.11');
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '6.6.6.6, 192.0.2.10', 'x-real-ip': '9.9.9.9' }))).toBe('untrusted:192.0.2.10');
    expect(getTrustedRequestIp(req({}))).toBe('untrusted:unknown');
});

test('account-scoped limiters ignore an unvouched address, so rotating it buys nothing', () => {
    delete process.env.TRUSTED_PROXY_HOPS;
    const keys = new Set(['1.1.1.1', '2.2.2.2'].map((xff) => accountLimiterIp(getTrustedRequestIp(req({ 'x-forwarded-for': xff })))));
    expect([...keys]).toEqual(['direct']);
    process.env.TRUSTED_PROXY_HOPS = '1';
    expect(accountLimiterIp(getTrustedRequestIp(req({ 'x-forwarded-for': '203.0.113.7' })))).toBe('203.0.113.7');
    expect(isTrustedClientIp('untrusted:1.1.1.1')).toBe(false);
});

test.each(['0', '', 'abc', '-1', '99'])('TRUSTED_PROXY_HOPS=%p is treated as no trusted proxy', (value) => {
    process.env.TRUSTED_PROXY_HOPS = value;
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '5.5.5.5' }))).toBe('untrusted:5.5.5.5');
});

test('one trusted proxy (Caddy): the right-most entry, never a client-prepended one', () => {
    process.env.TRUSTED_PROXY_HOPS = '1';
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }))).toBe('203.0.113.7');
    process.env.TRUSTED_PROXY_HOPS = '2';
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 10.0.0.2' }))).toBe('203.0.113.7');
    // Fewer entries than proxies: the request did not come through them.
    expect(getTrustedRequestIp(req({ 'x-forwarded-for': '6.6.6.6' }))).toBe('untrusted:6.6.6.6');
});

test('cf-connecting-ip only with TRUST_CF_CONNECTING_IP=true', () => {
    delete process.env.TRUSTED_PROXY_HOPS;
    expect(getTrustedRequestIp(req({ 'cf-connecting-ip': '7.7.7.7' }))).toBe('untrusted:unknown');
    process.env.TRUST_CF_CONNECTING_IP = 'true';
    expect(getTrustedRequestIp(req({ 'cf-connecting-ip': '7.7.7.7' }))).toBe('7.7.7.7');
});
