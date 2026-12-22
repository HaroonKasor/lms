// One `next` validator for the whole app: the auth screens use the same
// implementation as the course page's login modal.
import { safeNextPath, withNext } from '@/components/course-detail/safeNext';

export { safeNextPath, withNext };

/** Validated `next` that is not itself an auth page (no login → login loops). */
export function postAuthNext(next) {
    const safe = safeNextPath(next);
    if (!safe) return null;
    const path = safe.split(/[?#]/)[0];
    return /^\/(login|register|forgot-password|reset-password|verify-email|welcome)(\/|$)/.test(path) ? null : safe;
}
