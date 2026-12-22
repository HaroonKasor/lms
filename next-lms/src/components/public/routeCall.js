// Server-only: call a public GET route handler in-process (no HTTP hop) and
// keep its per-visitor rate limit honest by forwarding only the client-IP
// headers the handler's getRequestIp() reads. Never forwards cookies, so a
// page render can never act with the visitor's session through this helper.
// Never import this file from a client component.
import { headers } from 'next/headers';

const ORIGIN = 'http://public.internal';
const IP_HEADERS = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip'];

/**
 * @param {(request: Request, ctx?: object) => Promise<Response>} handler  the route's GET
 * @param {string} path  "/api/…?query" (only parsed by the handler)
 * @param {object} [params]  dynamic segment params, e.g. { slug }
 * @returns {Promise<{ ok: boolean, status: number, data: any, retryAfter: number|null }>}
 */
export async function callRoute(handler, path, params) {
    const incoming = await headers();
    const forwarded = new Headers();
    for (const name of IP_HEADERS) {
        const value = incoming.get(name);
        if (value) forwarded.set(name, value);
    }
    const response = await handler(new Request(`${ORIGIN}${path}`, { headers: forwarded }), params ? { params: Promise.resolve(params) } : undefined);
    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }
    const retryAfter = Number(response.headers.get('retry-after'));
    return { ok: response.ok, status: response.status, data, retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null };
}
