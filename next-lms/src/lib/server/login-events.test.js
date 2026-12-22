/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { loginEvent: { create: jest.fn(async () => ({ id: 1n })) } } }));
import prisma from '@/lib/prisma';
import { recordLoginEvent, userAgentFamily } from './login-events';

test('login events hash IPs and never persist raw addresses', async () => {
    await recordLoginEvent({ userId: 7, request: new Request('http://localhost', { headers: { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 Chrome/120.0' } }) });
    const data = prisma.loginEvent.create.mock.calls[0][0].data;
    expect(data.ipHash).toMatch(/^[a-f0-9]{64}$/); expect(`${data.ipHash} ${data.userAgent}`).not.toContain('203.0.113.9'); expect(userAgentFamily(data.userAgent)).toBe('Chrome');
});

test('the recorded network is the trusted proxy hop, not a client-supplied first X-Forwarded-For entry', async () => {
    const crypto = require('crypto');
    const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
    // Behind one trusted proxy (production Caddy; security review M1).
    process.env.TRUSTED_PROXY_HOPS = '1';
    await recordLoginEvent({ userId: 7, request: new Request('http://localhost', { headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.4' } }) });
    delete process.env.TRUSTED_PROXY_HOPS;
    const data = prisma.loginEvent.create.mock.calls.at(-1)[0].data;
    expect(data.ipHash).toBe(sha('198.51.100.4'));
    expect(data.ipHash).not.toBe(sha('6.6.6.6'));
});
