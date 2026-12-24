// Progress-save scheduler for one clip (B6.4).
//
// Calls POST /api/media/progress with { position, watchedDelta, duration }:
//   - at most once per `intervalMs` while playing (default 15 s);
//   - straight away on pause / end / clip switch, but never closer than
//     `minGapMs` to the previous send (extra flushes are coalesced);
//   - on tab hide (visibilitychange / pagehide) and on dispose, with
//     `keepalive: true` so the request survives the page going away;
//   - one request in flight at a time.
// watchedDelta is the real playback time since the last *successful* save, so
// a failed send loses nothing: the next attempt carries the whole remainder.
//
// Failures:
//   - network / 5xx / 401 retry with a growing backoff (status 'retrying');
//   - 409 PROGRESS_BUSY (the server's lock retries ran out) retries the same way;
//   - 429 and 503 also wait for Retry-After when sent, capped at MAX_RETRY_AFTER_MS;
//   - after the backoff list is used up the status becomes 'failed' and only
//     retryNow() sends again;
//   - 400/403/404 and any other 409 are permanent for this clip (status 'stopped').
//
// The server stays the source of truth: it clamps no-skip growth and decides
// completion; `onSaved` hands its answer back to the UI.

export const SAVE_INTERVAL_MS = 15000;
export const MIN_GAP_MS = 3000;
export const HIDE_MIN_GAP_MS = 1000;
export const BACKOFF_MS = [2000, 5000, 10000, 20000, 30000, 60000];
export const MAX_RETRY_AFTER_MS = 120000;

const PERMANENT = new Set([400, 403, 404, 409, 413, 415, 422]);

function round(value, digits = 1) {
    const factor = 10 ** digits;
    return Math.round(Number(value) * factor) / factor;
}

/**
 * @param {object} options
 * @param {(payload: object, meta: { keepalive: boolean, reason: string }) => Promise<{ok:boolean,status:number,data:any,error?:object}>} options.send
 * @param {(data: any) => void} [options.onSaved]
 * @param {(status: 'ok'|'retrying'|'failed'|'stopped', info?: object) => void} [options.onStatus]
 */
export function createProgressSaver({
    send,
    onSaved = () => {},
    onStatus = () => {},
    now = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    intervalMs = SAVE_INTERVAL_MS,
    minGapMs = MIN_GAP_MS,
    hideMinGapMs = HIDE_MIN_GAP_MS,
    backoff = BACKOFF_MS,
} = {}) {
    const state = {
        pendingDelta: 0,
        position: 0,
        duration: null,
        sentPosition: null,
        lastSentAt: now(),
        inFlight: false,
        inFlightDelta: 0,
        queued: null,
        timer: null,
        attempt: 0,
        status: 'ok',
        stopped: false,
        disposed: false,
    };

    const setStatus = (status, info) => {
        if (state.status === status && status === 'ok') return;
        state.status = status;
        onStatus(status, info);
    };

    // Something the server has not heard yet: unsent playback, a moved
    // position (seek back, restart), or the very first position of the clip.
    const dirty = () => state.pendingDelta > 0.05
        || (state.sentPosition !== null && Math.abs(state.position - state.sentPosition) >= 1)
        || (state.sentPosition === null && state.position > 0);

    const clearPending = () => {
        if (state.timer !== null) {
            clearTimer(state.timer);
            state.timer = null;
        }
    };

    const schedule = (ms, reason) => {
        clearPending();
        if (state.disposed) return;
        state.timer = setTimer(() => {
            state.timer = null;
            doSend(reason);
        }, Math.max(0, ms));
    };

    async function doSend(reason, { keepalive = false } = {}) {
        if (state.stopped || state.inFlight) return false;
        if (!dirty()) return false;
        clearPending();
        const delta = Math.max(0, state.pendingDelta);
        const payload = { position: round(state.position), watchedDelta: round(delta, 2) };
        if (Number.isFinite(state.duration) && state.duration > 0) payload.duration = round(state.duration);
        state.inFlight = true;
        state.inFlightDelta = delta;
        state.lastSentAt = now();
        const sentPosition = state.position;

        let result;
        try {
            result = await send(payload, { keepalive, reason });
        } catch {
            result = { ok: false, status: 0, error: { code: 'NETWORK_ERROR' } };
        }
        state.inFlight = false;
        state.inFlightDelta = 0;

        if (result?.ok) {
            state.pendingDelta = Math.max(0, state.pendingDelta - delta);
            state.sentPosition = sentPosition;
            state.attempt = 0;
            setStatus('ok');
            onSaved(result.data);
            const queued = state.queued;
            state.queued = null;
            if (queued && !state.disposed) flush(queued);
            return true;
        }

        const status = Number(result?.status) || 0;
        const busy = status === 409 && result?.error?.code === 'PROGRESS_BUSY';
        if (PERMANENT.has(status) && !busy) {
            state.stopped = true;
            clearPending();
            setStatus('stopped', { status, error: result?.error || null });
            return false;
        }
        if (state.disposed) return false;
        if (state.attempt >= backoff.length) {
            setStatus('failed', { status, error: result?.error || null });
            return false;
        }
        let wait = backoff[state.attempt];
        const retryAfter = Number(result?.error?.retryAfter);
        if ((status === 429 || status === 503) && Number.isFinite(retryAfter) && retryAfter > 0) wait = Math.max(wait, Math.min(retryAfter * 1000, MAX_RETRY_AFTER_MS));
        state.attempt += 1;
        setStatus('retrying', { status, error: result?.error || null, attempt: state.attempt });
        schedule(wait, 'retry');
        return false;
    }

    /** Called on every playback time update. `delta` = real seconds played since the last call. */
    function record({ position, delta = 0, duration } = {}) {
        if (state.disposed) return;
        const p = Number(position);
        if (Number.isFinite(p) && p >= 0) state.position = p;
        const d = Number(delta);
        if (Number.isFinite(d) && d > 0) state.pendingDelta += d;
        const dur = Number(duration);
        if (Number.isFinite(dur) && dur > 0) state.duration = dur;
        if (state.stopped || state.inFlight || state.status !== 'ok' || state.timer !== null) return;
        if (now() - state.lastSentAt >= intervalMs) doSend('interval');
    }

    /** Pause / end / switch: send soon, but never closer than minGapMs to the last send. */
    function flush(reason = 'flush') {
        if (state.disposed && reason !== 'switch') return;
        if (state.stopped || !dirty()) return;
        if (state.inFlight) {
            state.queued = reason;
            return;
        }
        if (state.status !== 'ok') return; // a retry is already scheduled and carries this data
        const wait = state.lastSentAt + minGapMs - now();
        if (wait > 0) schedule(wait, reason);
        else doSend(reason);
    }

    /** visibilitychange → hidden: send now with keepalive (only a 1 s floor). */
    function flushOnHide() {
        if (state.stopped || state.inFlight || !dirty()) return;
        if (now() - state.lastSentAt < hideMinGapMs) return;
        doSend('hide', { keepalive: true });
    }

    /** The "ลองบันทึกอีกครั้ง" button after the backoff ran out. */
    function retryNow() {
        if (state.stopped || state.inFlight) return;
        state.attempt = 0;
        doSend('manual');
    }

    /** Stop timers. A pending change is flushed first (clip switch / unmount). */
    function dispose() {
        if (state.disposed) return;
        clearPending();
        if (!state.stopped && !state.inFlight && dirty()) doSend('switch', { keepalive: true });
        state.disposed = true;
    }

    return {
        record,
        flush,
        flushOnHide,
        retryNow,
        dispose,
        get status() {
            return state.status;
        },
        /** Test / debug view. */
        snapshot: () => ({ ...state }),
    };
}
