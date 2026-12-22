// The server's clock at the moment an attempt starts.
//
// POST /api/quizzes decides "timed out" with the server clock against the
// `startedAt` the page sends (limit + 30 s grace). There is no start endpoint
// that returns server time, so the page reads the HTTP Date header of a HEAD
// request to the quiz itself (same origin, no body, no credentials leave the
// site) and sends that as `startedAt`. The countdown then ends at
//   local receive time + limit
// which is never later than the server's own deadline: the Date header is
// truncated to the second and the server adds a grace period on top.
// If the header is missing or the request fails, the local clock is used.

/**
 * @param {string} path same-origin path
 * @returns {Promise<{ startedAtMs: number, localStartMs: number }>}
 */
export async function readServerStart(path, { fetchImpl = typeof fetch === 'function' ? fetch : null, now = () => Date.now() } = {}) {
    const fallback = () => {
        const local = now();
        return { startedAtMs: local, localStartMs: local };
    };
    if (!fetchImpl || typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return fallback();
    try {
        const response = await fetchImpl(path, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' });
        const received = now();
        const header = response?.headers?.get?.('date');
        const server = header ? Date.parse(header) : NaN;
        // Ignore a wildly wrong header (proxy cache, broken clock): > 1 day off.
        if (!Number.isFinite(server) || Math.abs(server - received) > 86_400_000) return { startedAtMs: received, localStartMs: received };
        return { startedAtMs: server, localStartMs: received };
    } catch {
        return fallback();
    }
}

/** Local timestamp at which the countdown reaches zero, or null without a limit. */
export function localDeadline(localStartMs, timeLimitMin) {
    const minutes = Number(timeLimitMin);
    if (!Number.isFinite(minutes) || minutes <= 0) return null;
    return localStartMs + minutes * 60_000;
}
