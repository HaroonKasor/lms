// Time helpers shared by the player, transcript and notes.

/** Hard upper bound for any position we accept from a URL or note (24 h). */
export const MAX_POSITION = 86400;

/** 250 → "04:10"; 3725 → "1:02:05"; anything invalid → "00:00". */
export function formatTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * `?t=` deep link → whole seconds, or null when absent or invalid.
 * Only plain digits are accepted ("90"), never "1e3", "-5", "0x10" or "90s".
 */
export function parseStartParam(raw) {
    const text = Array.isArray(raw) ? raw[0] : raw;
    if (typeof text !== 'string' || !/^\d{1,6}$/.test(text)) return null;
    const value = Number(text);
    return value <= MAX_POSITION ? value : null;
}

/** `?clip=` → a positive integer id, or null. */
export function parseIdParam(raw) {
    const text = Array.isArray(raw) ? raw[0] : raw;
    if (typeof text !== 'string' || !/^\d{1,10}$/.test(text)) return null;
    const value = Number(text);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}
