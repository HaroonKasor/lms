// Which enrol-card state to show (Figma B1.3 / B1.3a–g / B1.3e / B5.3).
// Pure: every input comes from the server (the learner's enrolment from
// GET /api/enrollments, round dates / seats / approval read from the same
// columns the enrolment service checks). The card never invents a state; the
// server still decides on submit and its coded error wins (see errors.js).

const ACTIVE = new Set(['enrolled', 'in_progress', 'approved', 'learning']);
const INACTIVE = new Set(['cancelled', 'rejected', 'dropped', 'failed']);

/**
 * Enrolment status from either API shape (raw DB enum from POST, legacy upper
 * case from GET) → 'pending' | 'active' | 'completed' | 'inactive' |
 * 'suspended' | null.
 *
 * SUSPENDED (an admin hold) is neither "learning" nor "free to enrol again":
 * the server refuses both play and re-enrolment, so the card offers neither.
 * A status this file does not know is treated the same way — never as a
 * reason to show the enrol button.
 */
export function normaliseEnrollmentStatus(raw) {
    const value = String(raw || '').trim().toLowerCase();
    if (!value) return null;
    if (value === 'pending') return 'pending';
    if (value === 'completed') return 'completed';
    if (ACTIVE.has(value)) return 'active';
    if (INACTIVE.has(value)) return 'inactive';
    return 'suspended';
}

const time = (value) => {
    if (!value) return null;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? null : t;
};

/**
 * One round's registration / seat decision at `now`, following the contract
 * in docs/specs/design-gaps.md §2: both registration dates null = always
 * open; `maxLearners` null = unlimited; enrolled + in_progress + pending
 * take a seat.
 */
export function roundAvailability(round, now) {
    const at = new Date(now).getTime();
    const start = time(round?.registrationStart);
    const end = time(round?.registrationEnd);
    if (start !== null && at < start) return 'notOpen';
    if (end !== null && at > end) return 'closed';
    const max = round?.maxLearners;
    if (max !== null && max !== undefined && Number.isInteger(Number(max)) && Number(max) > 0
        && (Number(round?.seatsTaken) || 0) >= Number(max)) {
        return 'full';
    }
    return 'open';
}

/** Seats left, or null when the round has no cap. */
export function seatsLeft(round) {
    const max = Number(round?.maxLearners);
    if (!Number.isInteger(max) || max <= 0) return null;
    return Math.max(0, max - (Number(round?.seatsTaken) || 0));
}

/** The soonest other round whose registration opens later. */
export function nextRound(rounds = [], currentId, now) {
    const at = new Date(now).getTime();
    return rounds
        .filter((round) => round.id !== currentId)
        .filter((round) => {
            const start = time(round.registrationStart);
            return start !== null && start > at;
        })
        .sort((a, b) => time(a.registrationStart) - time(b.registrationStart))[0] || null;
}

/** Round the card shows first: the learner's own, then an open one, a full one, then the next to open. */
export function defaultRoundId(rounds = [], enrollment, now) {
    if (!rounds.length) return null;
    const mine = enrollment?.cohortId ? rounds.find((round) => round.id === Number(enrollment.cohortId)) : null;
    const status = normaliseEnrollmentStatus(enrollment?.status);
    if (mine && status && status !== 'inactive') return mine.id;
    const open = rounds.find((round) => roundAvailability(round, now) === 'open');
    if (open) return open.id;
    // A full round whose registration is still running is the "current" one (B1.3c).
    const full = rounds.find((round) => roundAvailability(round, now) === 'full');
    if (full) return full.id;
    const upcoming = nextRound(rounds, null, now);
    if (upcoming) return upcoming.id;
    return rounds[0].id;
}

/**
 * The card state.
 *   completed | pending | expired | notStarted | enrolled — the learner's own enrolment
 *   enrol | request | full | closed | notOpen | noRound    — the selected round
 *   prerequisite — the round is open but `missingPrerequisites` (courses the
 *   learner has not completed, the same rule POST /api/enrollments checks) is
 *   not empty, so the card points at those courses instead of an enrol button.
 */
export function resolveCta({ rounds = [], enrollment = null, selectedRoundId = null, now, missingPrerequisites = null }) {
    const status = normaliseEnrollmentStatus(enrollment?.status);
    const ownRound = enrollment?.cohortId ? rounds.find((round) => round.id === Number(enrollment.cohortId)) || null : null;

    if (status === 'completed') return { kind: 'completed', round: ownRound };
    if (status === 'suspended') return { kind: 'suspended', round: ownRound };
    if (status === 'pending') return { kind: 'pending', round: ownRound, sentAt: enrollment?.enrolledAt || null };
    if (status === 'active') {
        const end = time(enrollment?.learningEndAt);
        if (end !== null && end < new Date(now).getTime()) {
            return { kind: 'expired', round: ownRound, endedAt: enrollment.learningEndAt, next: nextRound(rounds, ownRound?.id, now) };
        }
        // The player refuses LEARN_WINDOW_NOT_STARTED until the window opens.
        const start = time(enrollment?.learningStartAt);
        if (start !== null && start > new Date(now).getTime()) {
            return { kind: 'notStarted', round: ownRound, startsAt: enrollment.learningStartAt };
        }
        return { kind: 'enrolled', round: ownRound };
    }

    const round = rounds.find((item) => item.id === Number(selectedRoundId)) || null;
    if (!round) return { kind: 'noRound', round: null };
    const next = nextRound(rounds, round.id, now);
    const availability = roundAvailability(round, now);
    if (availability === 'notOpen') return { kind: 'notOpen', round, next };
    if (availability === 'closed') return { kind: 'closed', round, next };
    if (availability === 'full') return { kind: 'full', round, next };
    if (Array.isArray(missingPrerequisites) && missingPrerequisites.length) {
        return { kind: 'prerequisite', round, next, missing: missingPrerequisites };
    }
    return { kind: round.approval ? 'request' : 'enrol', round, next };
}

/** Where "เข้าเรียนต่อ" goes: the media player when the course has one. */
export function learnHref(course) {
    const id = Number(course?.id);
    return course?.isMedia ? `/courses/${id}/play` : `/courses/${id}/learn`;
}
