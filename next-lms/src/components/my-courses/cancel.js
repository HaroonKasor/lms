// Turns a failed POST /api/enrollments/:id/cancel (an apiFetch result) into
// what the learner sees. The route sends coded errors; FORBIDDEN carries a
// generic code, so the code picks the Thai text. Any other specific backend
// message is shown as it is (ui-design-rules §6), then apiFetch's own text
// (network, rate limit, server error), then a generic fallback.
import { m } from './strings';

/** { message, refresh } — refresh: the list is stale, reload it from the server. */
export function cancelFailure(result) {
    const status = Number(result?.status) || 0;
    const code = String(result?.error?.code || '');
    if (status === 401) return { message: m.errors.UNAUTHORIZED, refresh: false };
    if (status === 403 || code === 'FORBIDDEN') return { message: m.errors.FORBIDDEN, refresh: false };
    if (status === 404 || code === 'ENROLLMENT_NOT_FOUND') return { message: m.errors.ENROLLMENT_NOT_FOUND, refresh: true };
    return { message: result?.error?.message || m.errors.generic, refresh: false };
}
