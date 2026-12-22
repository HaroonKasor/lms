const RESERVED_STATUSES = new Set(["enrolled", "in_progress", "pending"]);

/** Returns the registration and capacity decision for a round. */
export function evaluateRoundAvailability(
  round,
  enrolledCount,
  now = new Date(),
) {
  const start = round?.registration_start
    ? new Date(round.registration_start)
    : null;
  const end = round?.registration_end ? new Date(round.registration_end) : null;

  if (start && now < start)
    return { allowed: false, code: "REGISTRATION_CLOSED" };
  if (end && now > end) return { allowed: false, code: "REGISTRATION_CLOSED" };

  const rawMaximum = round?.max_learners;
  // Authoring stores unlimited rounds as NULL. Do not coerce NULL/undefined
  // or an empty legacy value to zero; maxLearners=0 is invalid authoring data.
  if (rawMaximum === null || rawMaximum === undefined || rawMaximum === "") {
    return { allowed: true, code: null };
  }
  const maximum = Number(rawMaximum);
  if (Number.isInteger(maximum) && maximum >= 0 && enrolledCount >= maximum) {
    return { allowed: false, code: "ROUND_FULL" };
  }

  return { allowed: true, code: null };
}

/** Returns whether an enrollment status reserves a course or round seat. */
export function reservesSeat(status) {
  return RESERVED_STATUSES.has(String(status || "").toLowerCase());
}

/** Returns the first status for an enrollment request. */
export function initialEnrollmentStatus(requiresApproval) {
  return requiresApproval ? "pending" : "enrolled";
}

/** Validates admin transitions from the pending state. */
export function enrollmentTransition(currentStatus, requestedStatus) {
  const current = String(currentStatus || "").toLowerCase();
  const target = String(requestedStatus || "").toLowerCase();

  if (current === "pending" && ["enrolled", "rejected"].includes(target))
    return target;
  if (["suspended", "enrolled"].includes(target)) return target;
  return null;
}
