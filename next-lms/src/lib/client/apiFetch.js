// Same-origin JSON client for the browser (and tests).
//
// Decision: apiFetch never throws for HTTP or network problems. It always
// resolves to one of:
//   { ok: true,  status, data }
//   { ok: false, status, data, error: { status, code, message, field, retryAfter } }
// so a page can branch on `result.ok` without try/catch. Only programmer
// mistakes (a cross-origin URL) throw, as an ApiError, before any request.
//
// Error shapes it understands (docs/specs/api-errors.md):
//   coded:  { "error": { "code": "INVALID_TITLE", "message": "...", "field": "title" } }
//   legacy: { "error": "Invalid course id" }
// The backend's own message is shown when it is specific; generic ones
// (UNAUTHORIZED, FORBIDDEN, INTERNAL_ERROR, ...) are replaced by Thai text
// that says what happened and what to do (ui-design-rules §6: 401 and 403
// must read differently).
//
// No tokens are read or stored here: the session is the HttpOnly cookie,
// sent with credentials: 'same-origin'.

import { apiStrings as s } from './strings';

export class ApiError extends Error {
    constructor(message, { status = 0, code = 'CLIENT_ERROR', field = null } = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.field = field;
    }
}

let unauthorizedHandler = null;

/** App-wide hook for 401 (e.g. open the B7.7 session-expired modal). Returns an unsubscribe. */
export function setUnauthorizedHandler(handler) {
    unauthorizedHandler = typeof handler === 'function' ? handler : null;
    return () => {
        if (unauthorizedHandler === handler) unauthorizedHandler = null;
    };
}

const GENERIC_CODES = new Set(['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'INTERNAL_ERROR', 'RATE_LIMITED', 'MAINTENANCE']);
const GENERIC_LEGACY = /^(unauthorized|forbidden|not found|internal server error|too many requests|bad request)\.?$/i;

function fallbackFor(status) {
    if (status === 401) return { code: 'UNAUTHORIZED', message: s.unauthorized };
    if (status === 403) return { code: 'FORBIDDEN', message: s.forbidden };
    if (status === 404) return { code: 'NOT_FOUND', message: s.notFound };
    if (status === 413) return { code: 'TOO_LARGE', message: s.tooLarge };
    if (status === 429) return { code: 'RATE_LIMITED', message: s.rateLimited };
    if (status === 503) return { code: 'MAINTENANCE', message: s.maintenance };
    if (status >= 500) return { code: 'INTERNAL_ERROR', message: s.server };
    return { code: `HTTP_${status}`, message: s.generic };
}

/** Turn any error body into { code, message, field } (exported for tests and reuse). */
export function normaliseError(status, body) {
    const fallback = fallbackFor(status);
    const raw = body && typeof body === 'object' ? body.error : null;
    if (raw && typeof raw === 'object') {
        const code = typeof raw.code === 'string' && raw.code ? raw.code : fallback.code;
        const specific = typeof raw.message === 'string' && raw.message.trim() && !GENERIC_CODES.has(code);
        return { code, message: specific ? raw.message.trim() : fallback.message, field: typeof raw.field === 'string' ? raw.field : null };
    }
    if (typeof raw === 'string' && raw.trim()) {
        const text = raw.trim();
        return { code: fallback.code, message: GENERIC_LEGACY.test(text) ? fallback.message : text, field: null };
    }
    if (body && typeof body === 'object' && typeof body.message === 'string' && body.message.trim()) {
        return { code: fallback.code, message: body.message.trim(), field: null };
    }
    return { code: fallback.code, message: fallback.message, field: null };
}

function assertSameOrigin(path) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
        throw new ApiError(s.crossOrigin, { code: 'CROSS_ORIGIN' });
    }
}

async function readBody(response) {
    if (response.status === 204 || response.status === 205) return null;
    const type = response.headers.get('content-type') || '';
    if (type.includes('application/json')) {
        try {
            return await response.json();
        } catch {
            return null;
        }
    }
    try {
        const text = await response.text();
        return text || null;
    } catch {
        return null;
    }
}

/**
 * @param {string} path  same-origin path, e.g. "/api/catalog/courses?page=2"
 * @param {object} [options]
 * @param {string} [options.method]  default GET
 * @param {*} [options.body]  plain object → JSON; FormData / Blob / string sent as-is
 * @param {object} [options.headers]
 * @param {AbortSignal} [options.signal]
 * @param {(error) => void} [options.onUnauthorized]  per-call 401 hook (else the app-wide one)
 */
export async function apiFetch(path, { method = 'GET', body, headers = {}, signal, onUnauthorized } = {}) {
    assertSameOrigin(path);

    const init = {
        method,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...headers },
        signal,
    };
    if (body !== undefined && body !== null) {
        const passThrough = (typeof FormData !== 'undefined' && body instanceof FormData)
            || (typeof Blob !== 'undefined' && body instanceof Blob)
            || typeof body === 'string';
        if (passThrough) {
            init.body = body;
        } else {
            init.body = JSON.stringify(body);
            init.headers['Content-Type'] = 'application/json';
        }
    }

    let response;
    try {
        response = await fetch(path, init);
    } catch (cause) {
        if (cause?.name === 'AbortError') {
            return { ok: false, status: 0, data: null, error: { status: 0, code: 'ABORTED', message: s.aborted, field: null } };
        }
        return { ok: false, status: 0, data: null, error: { status: 0, code: 'NETWORK_ERROR', message: s.network, field: null } };
    }

    const data = await readBody(response);
    if (response.ok) return { ok: true, status: response.status, data };

    const error = { status: response.status, ...normaliseError(response.status, data) };
    const retryAfter = Number(response.headers.get('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;

    if (response.status === 401) {
        const hook = onUnauthorized || unauthorizedHandler;
        try {
            hook?.(error);
        } catch {
            // A failing UI hook must not hide the original result.
        }
    }
    return { ok: false, status: response.status, data, error };
}

export default apiFetch;
