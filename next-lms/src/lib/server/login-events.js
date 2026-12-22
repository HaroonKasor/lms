import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { getTrustedRequestIp } from '@/lib/request-ip';

// The same trusted-proxy rule as rate limiting: the first X-Forwarded-For
// entry is whatever the client sent, so it is never used.
function ipFrom(request) {
    const ip = getTrustedRequestIp(request);
    return ip && ip !== 'unknown' ? ip : '';
}

// Authentication routes call this only after a successful login. It deliberately
// stores a one-way IP digest, never a session token, credential, or raw address.
export async function recordLoginEvent({ userId, request, provider = 'password' }) {
    const ip = ipFrom(request);
    const ipHash = ip ? crypto.createHash('sha256').update(ip).digest('hex') : null;
    const userAgent = String(request?.headers?.get?.('user-agent') || '').slice(0, 500) || null;
    return prisma.loginEvent.create({
        data: { userId: BigInt(userId), ipHash, userAgent, provider: String(provider).slice(0, 32) },
        select: { id: true },
    });
}

export function userAgentFamily(value) {
    const ua = String(value || '');
    if (/Edg\//i.test(ua)) return 'Edge';
    if (/Firefox\//i.test(ua)) return 'Firefox';
    if (/Chrome\//i.test(ua)) return 'Chrome';
    if (/Safari\//i.test(ua)) return 'Safari';
    return ua ? 'Other' : 'Unknown';
}
