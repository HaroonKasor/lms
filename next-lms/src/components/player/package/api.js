// Learner lesson-package endpoints (docs/specs/phase6-lesson-packages.md).
// Every apiFetch call resolves to { ok, status, data, error } and never throws.
// The client never sends `completed`: the server derives completion from
// credited reading time and first answers (QA round 3 N1/N7).

import { apiFetch } from '@/lib/client/apiFetch';

const root = (id) => `/api/lesson-packages/${encodeURIComponent(String(id))}`;

// 409 PROGRESS_BUSY: the server was saving this learner's progress at the same
// moment. Both writes below are idempotent, so they are repeated a few times
// with a short backoff (3 attempts in all). No other status or code is retried.
const BUSY_DELAYS_MS = [300, 800];

const isBusy = (result) => !result.ok && result.status === 409 && result.error?.code === 'PROGRESS_BUSY';

// `isStale()` (progress beacons only) stops the retry once a newer beacon has
// been sent, so an old page number can never overwrite a newer one.
async function withBusyRetry(call, isStale) {
    let result = await call();
    for (const delay of BUSY_DELAYS_MS) {
        if (!isBusy(result) || isStale?.()) break;
        await new Promise((resolve) => setTimeout(resolve, delay + Math.floor(Math.random() * 100)));
        if (isStale?.()) break;
        result = await call();
    }
    return result;
}

/** True when a failed result is the server's "busy, try again" answer. */
export const isProgressBusy = isBusy;

export const getLearnerPackage = (id, signal) => apiFetch(root(id), { signal });

/** Strict beacon body: { currentPage, watchedDelta? } with the delta rounded into 0–3600 s. */
export function progressBody({ currentPage, watchedDelta }) {
    const body = { currentPage };
    if (typeof watchedDelta === 'number' && Number.isFinite(watchedDelta)) body.watchedDelta = Math.max(0, Math.min(3600, Math.round(watchedDelta)));
    return body;
}

/** Reading beacon: the page being read and the seconds it was visible since the last beacon. */
export function sendProgress(id, progress, isStale) {
    return withBusyRetry(() => apiFetch(`${root(id)}/progress`, { method: 'PUT', body: progressBody(progress) }), isStale);
}

/**
 * Last beacon when the tab is hidden, closed or the view unmounts (Phase 6
 * gap 7). navigator.sendBeacon queues a POST the browser delivers even after
 * the page is gone; a string body goes out as text/plain, which the POST
 * route accepts (same-origin only). If the beacon is unavailable or refused
 * (queue full), fetch with keepalive sends the same body as the PUT.
 * Sources: MDN "Navigator: sendBeacon() method" and "Document:
 * visibilitychange event" (send analytics on visibilitychange, not unload).
 * Returns 'beacon' | 'fetch' | null; the response is never read.
 */
export function sendProgressOnLeave(id, progress) {
    const url = `${root(id)}/progress`;
    const body = JSON.stringify(progressBody(progress));
    try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, body)) return 'beacon';
    } catch {
        // fall through to fetch
    }
    try {
        if (typeof fetch === 'function') {
            fetch(url, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
            return 'fetch';
        }
    } catch {
        // nothing else to try: the next interval beacon carries the time
    }
    return null;
}

/** First answers count for the score; later ones only get practice feedback. */
export const sendAnswer = (id, pageId, answers) => withBusyRetry(() => apiFetch(`${root(id)}/answer`, { method: 'POST', body: { pageId: Number(pageId), answers } }));
