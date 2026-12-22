import { authoringError, effectiveRoundValue } from './rules';
import { evaluateRoundAvailability } from '@/lib/design-gaps/enrollment';

/** Executes the ordered authoring enrolment checks and returns the first failure. */
export function checkAuthoringEnrollment({
    course,
    round,
    user,
    userGroups = [],
    missingPrerequisites = [],
    existingEnrollment = null,
    enrolledCount = 0,
    now = new Date(),
}) {
    if (course?.authoringStatus !== 'active') return { code: 'COURSE_INACTIVE' };
    if (effectiveRoundValue(round, course, 'authoringStatus') !== 'active') return { code: 'ROUND_INACTIVE' };
    const availability = evaluateRoundAvailability(round, enrolledCount, now);
    if (!availability.allowed && availability.code === 'REGISTRATION_CLOSED') return { code: availability.code };
    if (String(user?.status || '').toLowerCase() !== 'active') return { code: 'USER_INACTIVE' };
    const restrictedGroups = Array.isArray(round?.groupIds) ? round.groupIds.map(String) : [];
    if (restrictedGroups.length > 0 && !userGroups.map(String).some((group) => restrictedGroups.includes(group))) {
        return { code: 'GROUP_RESTRICTED' };
    }
    if (missingPrerequisites.length > 0) return { code: 'PREREQUISITES_MISSING', missingCourses: missingPrerequisites };
    // A rejected request stays rejected until an admin resets it (QA round 2 F23).
    if (existingEnrollment && String(existingEnrollment.status).toLowerCase() === 'rejected') return { code: 'ENROLLMENT_REJECTED' };
    if (existingEnrollment && String(existingEnrollment.status).toLowerCase() !== 'cancelled') {
        return { code: 'ALREADY_ENROLLED' };
    }
    if (!availability.allowed) return { code: availability.code };
    return { code: null };
}

/** Throws a coded error for an unsuccessful ordered enrolment decision. */
export function assertAuthoringEnrollment(input) {
    const result = checkAuthoringEnrollment(input);
    if (result.code) {
        throw authoringError(result.code, 'Enrollment is not available for this round.', null);
    }
    return result;
}
