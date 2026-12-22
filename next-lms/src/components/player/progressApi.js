// POST /api/media/progress for the save scheduler.
//
// Normal saves go through apiFetch (one error shape, and the app-wide 401
// hook opens the "sign in again" dialog). The save fired while the tab is
// hidden or the page is going away uses fetch with keepalive, which apiFetch
// does not offer; its result is normalised the same way.

import { apiFetch, normaliseError } from '@/lib/client/apiFetch';

const PATH = '/api/media/progress';

export async function postProgress(body, { keepalive = false } = {}) {
    if (!keepalive) return apiFetch(PATH, { method: 'POST', body });
    let response;
    try {
        response = await fetch(PATH, {
            method: 'POST',
            credentials: 'same-origin',
            keepalive: true,
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        return { ok: false, status: 0, data: null, error: { status: 0, code: 'NETWORK_ERROR', message: '', field: null } };
    }
    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }
    if (response.ok) return { ok: true, status: response.status, data };
    const error = { status: response.status, ...normaliseError(response.status, data) };
    const retryAfter = Number(response.headers.get('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
    return { ok: false, status: response.status, data, error };
}
