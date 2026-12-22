// Turns an apiFetch failure into the text the learner sees and, for some
// codes, the card state the server has just told us about. The enrolment
// service sends one generic English sentence for every code, so the code picks
// a specific Thai message (ui-design-rules §7); any other backend message is
// shown as is (§6).

import { s } from './strings';

/** { message, kind? , relogin? } for a failed POST /api/enrollments. */
export function enrolFailure(result) {
    const code = result?.error?.code || '';
    const status = Number(result?.status) || 0;
    if (status === 401) return { message: s.errors.UNAUTHORIZED, relogin: true };
    if (code === 'PREREQUISITES_MISSING') {
        const names = (Array.isArray(result?.data?.missingCourses) ? result.data.missingCourses : [])
            .map((course) => String(course?.title || course?.name || '').trim())
            .filter(Boolean);
        return { message: names.length ? s.errors.prerequisitesList(names.join(', ')) : s.errors.PREREQUISITES_MISSING };
    }
    if (code === 'ROUND_FULL') return { message: s.errors.ROUND_FULL, kind: 'full' };
    if (code === 'REGISTRATION_CLOSED') return { message: s.errors.REGISTRATION_CLOSED, kind: 'closed' };
    if (code === 'ALREADY_ENROLLED') return { message: s.errors.ALREADY_ENROLLED, refresh: true };
    if (s.errors[code] && typeof s.errors[code] === 'string') return { message: s.errors[code] };
    if (status === 403) return { message: s.errors.FORBIDDEN };
    return { message: result?.error?.message || s.errors.ROUND_NOT_FOUND };
}

/** Text for a failed POST /api/enrollments/:id/cancel. */
export function cancelFailure(result) {
    const status = Number(result?.status) || 0;
    if (status === 401) return { message: s.errors.UNAUTHORIZED, relogin: true };
    if (status === 403) return { message: s.errors.cancelForbidden };
    if (status === 404) return { message: s.errors.cancelNotFound };
    return { message: result?.error?.message };
}

/** Text for a failed review write. */
export function reviewFailure(result) {
    const code = result?.error?.code || '';
    if (Number(result?.status) === 401) return s.errors.UNAUTHORIZED;
    return s.reviewErrors[code] || result?.error?.message;
}
