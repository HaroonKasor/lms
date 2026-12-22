// YouTube embed protocol (the IFrame "widget" postMessage channel) — the same
// approach the legacy learn page uses, without loading YouTube's script:
// the parent posts {"event":"listening"} and {"event":"command"} messages and
// reads back onReady / infoDelivery / onStateChange / onError.

export const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com';
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

/** Privacy-enhanced embed URL: no autoplay, no YouTube controls or keyboard. */
export function embedUrl(youtubeId, { origin, start = 0 } = {}) {
    if (!YOUTUBE_ID.test(String(youtubeId || ''))) return null;
    const params = new URLSearchParams({
        enablejsapi: '1',
        controls: '0',
        disablekb: '1',
        fs: '0',
        rel: '0',
        playsinline: '1',
        iv_load_policy: '3',
        modestbranding: '1',
    });
    if (origin) params.set('origin', origin);
    const startAt = Math.floor(Number(start) || 0);
    if (startAt > 0) params.set('start', String(startAt));
    return `${YOUTUBE_ORIGIN}/embed/${youtubeId}?${params}`;
}

/**
 * Accept a message only from our own embed: exact origin AND the iframe's
 * window as source. Returns { event, info } or null.
 */
export function readMessage(event, expectedSource) {
    if (!event || event.origin !== YOUTUBE_ORIGIN) return null;
    if (!expectedSource || event.source !== expectedSource) return null;
    let payload = event.data;
    if (typeof payload === 'string') {
        if (payload.length > 100000 || payload[0] !== '{') return null;
        try {
            payload = JSON.parse(payload);
        } catch {
            return null;
        }
    }
    if (!payload || typeof payload !== 'object' || typeof payload.event !== 'string') return null;
    return { event: payload.event, info: payload.info ?? null };
}

/** YouTube onError codes → the player's error kinds (B6.2 / B6.3). */
export function errorKind(code) {
    const n = Number(code);
    if (n === 100 || n === 101 || n === 150 || n === 2) return 'removed';
    return 'network';
}

export function commandMessage(func, args = [], id) {
    return JSON.stringify({ event: 'command', func, args, id, channel: 'widget' });
}

export function listeningMessage(id) {
    return JSON.stringify({ event: 'listening', id, channel: 'widget' });
}
