// Where a clip starts when it loads (B3.1 resume prompt, `?t=` deep link).

import { clampSeek } from './seek';

/** Below this many seconds there is nothing worth resuming. */
export const RESUME_MIN_SECONDS = 5;
/** At or past this share of the clip it counts as finished: start over. */
export const RESUME_END_SHARE = 0.95;

/**
 * @returns {{ mode: 'start', at: number, blocked: boolean } | { mode: 'prompt', at: number }}
 *   'prompt' → ask "ดูต่อจาก mm:ss" vs "เริ่มใหม่"; 'start' → just cue `at`.
 */
export function resumeDecision({ position = 0, duration = null, completed = false, startAt = null, allowed = Infinity } = {}) {
    if (startAt !== null && startAt !== undefined && Number.isFinite(Number(startAt))) {
        const { time, blocked } = clampSeek(Number(startAt), { allowed, duration: duration ?? Infinity });
        return { mode: 'start', at: time, blocked };
    }
    const pos = Math.max(0, Number(position) || 0);
    const dur = Number(duration);
    const nearEnd = Number.isFinite(dur) && dur > 0 && pos >= dur * RESUME_END_SHARE;
    if (completed || pos < RESUME_MIN_SECONDS || nearEnd) return { mode: 'start', at: 0, blocked: false };
    return { mode: 'prompt', at: pos };
}

/** The learner's answer to the prompt → the second to cue. */
export function resumeTarget(choice, at) {
    return choice === 'resume' ? Math.max(0, Number(at) || 0) : 0;
}
