/**
 * The client address for rate limits and login history (security review M1).
 *
 * Forwarding headers are client-controlled unless a proxy we run rewrites
 * them, so the deployment must say which hops to trust:
 *
 * - TRUSTED_PROXY_HOPS=N (production behind Caddy: N=1, with the app port
 *   unpublished): the N-th entry from the right in X-Forwarded-For is the
 *   client. In production, Caddy sends a single resolved address, derived
 *   from CF-Connecting-IP for a trusted Cloudflare peer or the direct peer.
 * - TRUSTED_PROXY_HOPS=0 (default; also a request with fewer entries than
 *   trusted hops): no proxy is trusted. Next.js route handlers cannot read the
 *   socket address; Next only fills X-Forwarded-For with it when the client
 *   sent none. So the right-most entry is the real socket address for an
 *   honest client, and a forged one for a client that sends the header. The
 *   key is returned as `untrusted:<entry>`: an honest client keeps its own
 *   bucket (never one global bucket that one attacker could exhaust for
 *   everyone), and callers that guard an account (login, forgot-password)
 *   key such requests by the account alone, see `accountLimiterIp`, so
 *   rotating the header buys no extra guesses. X-Real-IP is ignored.
 * - TRUST_CF_CONNECTING_IP=true: only when the app is reachable solely
 *   through Cloudflare.
 *
 * Never use the left-most X-Forwarded-For value.
 */
export const UNTRUSTED_PREFIX = 'untrusted:';

function trustedProxyHops() {
    const configured = Number.parseInt(String(process.env.TRUSTED_PROXY_HOPS ?? '0').trim() || '0', 10);
    return Number.isInteger(configured) && configured > 0 && configured <= 10 ? configured : 0;
}

export function getTrustedRequestIp(request) {
    const headers = request?.headers;
    if (!headers) return 'unknown';
    if (String(process.env.TRUST_CF_CONNECTING_IP || '').trim().toLowerCase() === 'true') {
        const cf = String(headers.get('cf-connecting-ip') || '').trim();
        if (cf) return cf;
    }
    const entries = String(headers.get('x-forwarded-for') || '')
        .split(',').map((value) => value.trim()).filter(Boolean);
    const hops = trustedProxyHops();
    if (hops > 0 && entries.length >= hops) return entries[entries.length - hops] || 'unknown';
    if (hops > 0 && !entries.length) {
        const realIp = String(headers.get('x-real-ip') || '').trim();
        if (realIp) return realIp;
    }
    return `${UNTRUSTED_PREFIX}${(entries.at(-1) || 'unknown').slice(0, 64)}`;
}

/** True when the address came from a trusted proxy (or Cloudflare). */
export function isTrustedClientIp(ip) {
    return !String(ip || '').startsWith(UNTRUSTED_PREFIX) && ip !== 'unknown';
}

/**
 * The address part of an account-scoped limiter key (login, forgot-password):
 * the client address when a trusted proxy vouches for it, otherwise one
 * constant, so the key becomes the account alone and a forged
 * X-Forwarded-For cannot mint fresh buckets for the same account.
 */
export function accountLimiterIp(ip) {
    return isTrustedClientIp(ip) ? ip : 'direct';
}

/** Keep IPv6 privacy addresses on the same network in one login bucket. */
export function loginLimiterIp(ip) {
    const untrusted = ip.startsWith(UNTRUSTED_PREFIX);
    const address = untrusted ? ip.slice(UNTRUSTED_PREFIX.length) : ip;
    if (!/^[a-f0-9:.]+$/i.test(address) || !address.includes(':')) return ip;

    // The URL parser validates and canonicalizes IPv6, including IPv4-mapped addresses.
    let normalized;
    try {
        normalized = new URL('http://[' + address + ']').hostname.slice(1, -1);
    } catch {
        return ip;
    }
    const prefix = untrusted ? UNTRUSTED_PREFIX : '';
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
    if (mapped) {
        const high = Number.parseInt(mapped[1], 16);
        const low = Number.parseInt(mapped[2], 16);
        return prefix + [high >> 8, high & 255, low >> 8, low & 255].join('.');
    }

    const [left, right] = normalized.split('::');
    const leading = left ? left.split(':') : [];
    const trailing = right ? right.split(':') : [];
    const groups = right === undefined ? leading : [
        ...leading,
        ...Array(8 - leading.length - trailing.length).fill('0'),
        ...trailing,
    ];
    return prefix + groups.slice(0, 4).join(':') + '::/64';
}
