// AI course finder state machine (Figma H1–H3b). Pure, so it is unit-tested
// without a browser. The text in the box is separate component state; this
// only tracks what happened to the last question that was sent.
//
//   idle ──SUBMIT──▶ thinking ──SUCCESS──▶ result
//                       │  └────SUCCESS (fallback) / FAILURE──▶ error
//   error ──SUBMIT (retry)──▶ thinking        any ──RESET──▶ idle

export const MAX_MESSAGE = 500;

export const initialFinderState = { status: 'idle', message: '', result: null, error: null };

/** 'keyword' (H1: show instant catalogue results) or 'sentence' (H2: ask only on submit). */
export function inputMode(text) {
    const value = String(text || '').trim();
    if (!value) return 'empty';
    const words = value.split(/\s+/).length;
    return value.length <= 24 && words <= 2 ? 'keyword' : 'sentence';
}

/** Normalise an apiFetch failure into the error the panel shows. */
export function finderError(failure) {
    const status = Number(failure?.status) || 0;
    const code = String(failure?.code || '');
    if (code === 'AI_DAILY_CAP_REACHED') return { kind: 'dailyCap' };
    if (status === 429 || code === 'RATE_LIMITED') {
        const retryAfter = Number(failure?.retryAfter);
        return { kind: 'rateLimited', retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null };
    }
    if (status === 400 && (code === 'INVALID_MESSAGE' || code === 'INVALID_JSON')) return { kind: 'invalid' };
    return { kind: 'failed' };
}

/** Keep only well-formed cards; the reply stays a plain string. */
function sanitiseResult(data) {
    const courses = (Array.isArray(data?.courses) ? data.courses : [])
        .filter((c) => c && Number.isSafeInteger(Number(c.id)) && Number(c.id) > 0 && typeof c.title === 'string')
        .map((c) => ({ ...c, id: Number(c.id) }));
    const paths = (Array.isArray(data?.paths) ? data.paths : [])
        .filter((p) => p && Number.isSafeInteger(Number(p.id)) && Number(p.id) > 0 && typeof p.title === 'string')
        .map((p) => ({ ...p, id: Number(p.id) }));
    return {
        reply: typeof data?.reply === 'string' ? data.reply : '',
        courses,
        paths,
        refused: data?.refused === true,
    };
}

export function finderReducer(state, action) {
    switch (action.type) {
        case 'SUBMIT': {
            const message = String(action.message || '').trim();
            if (!message || message.length > MAX_MESSAGE || state.status === 'thinking') return state;
            return { status: 'thinking', message, result: null, error: null };
        }
        case 'SUCCESS': {
            if (state.status !== 'thinking') return state;
            // fallback:true is the API's "could not answer" payload (H3b).
            if (action.data?.fallback === true) return { ...state, status: 'error', error: { kind: 'failed' } };
            return { ...state, status: 'result', result: sanitiseResult(action.data), error: null };
        }
        case 'FAILURE': {
            if (state.status !== 'thinking') return state;
            return { ...state, status: 'error', error: finderError(action.error) };
        }
        case 'RESET':
            return initialFinderState;
        default:
            return state;
    }
}

/** "45 วินาที" / "3 นาที" for a Retry-After value in seconds. */
export function waitText(seconds, strings) {
    if (!seconds) return strings.moment;
    return seconds < 60 ? strings.seconds(seconds) : strings.minutes(Math.ceil(seconds / 60));
}
