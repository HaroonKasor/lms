// No-skip seek policy, client side (B3.2).
//
// The server is the source of truth: POST /api/media/progress clamps any
// maxPositionSec growth to watchedDelta + 5 s under NO_SKIP_UNWATCHED and
// decides completion. This module only keeps the UI honest, so a learner
// never sees the playhead jump somewhere the server will not credit.

/** Seconds of slack past the furthest watched point (keyboard / rounding). */
export const SEEK_SLACK = 1;

/** Largest gap between two time updates that still counts as playback. */
export const MAX_PLAYBACK_STEP = 2.5;

/**
 * Furthest point the learner may seek to.
 * Infinity when the course is free-seek or the clip is already completed.
 */
export function allowedMax({ noSkip, completed, furthest }) {
    if (!noSkip || completed) return Infinity;
    return Math.max(0, Number(furthest) || 0);
}

/**
 * Clamp a requested seek target.
 * Returns { time, blocked } — `blocked` is true when the request went past
 * the allowed point and was pulled back (the UI then shows the notice).
 * Seeking back is always allowed.
 */
export function clampSeek(target, { allowed = Infinity, duration = Infinity } = {}) {
    const requested = Number(target);
    const end = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : Infinity;
    let time = Number.isFinite(requested) ? Math.max(0, Math.min(requested, end)) : 0;
    let blocked = false;
    if (Number.isFinite(allowed) && time > allowed + SEEK_SLACK) {
        time = Math.max(0, allowed);
        blocked = true;
    }
    return { time, blocked };
}

/**
 * Track the furthest point reached by continuous playback.
 * A forward step larger than MAX_PLAYBACK_STEP is a jump (a seek), so it does
 * not move `furthest`. Returns the new furthest value.
 */
export function advanceFurthest({ furthest, previous, current }) {
    const prev = Number(previous);
    const now = Number(current);
    const base = Math.max(0, Number(furthest) || 0);
    if (!Number.isFinite(prev) || !Number.isFinite(now)) return base;
    const step = now - prev;
    if (step < 0 || step > MAX_PLAYBACK_STEP) return base;
    // Playback that starts behind the furthest point and catches up extends it.
    if (prev <= base + SEEK_SLACK) return Math.max(base, now);
    return base;
}
