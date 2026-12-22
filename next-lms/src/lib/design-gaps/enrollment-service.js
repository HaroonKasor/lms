import { isRetryableTransactionError, withDeadlockRetry } from "@/lib/server/db-retry";
/** DB statuses a learner (or admin) may cancel / withdraw. */
export const CANCELLABLE_STATUSES = ["enrolled", "in_progress", "pending"];

/** Cancels an enrollment and clears learner-owned course activity in one transaction. */
export async function cancelEnrollment(tx, enrollment) {
  await tx.learningProgress.deleteMany({
    where: { enrollmentId: enrollment.id },
  });
  await tx.quizAttempt.deleteMany({ where: { enrollmentId: enrollment.id } });
  await tx.mediaProgress.deleteMany({
    where: {
      userId: enrollment.userId,
      mediaCourse: { course: { id: enrollment.courseId } },
    },
  });
  await tx.xapiRegistration.deleteMany({
    where: { enrollmentId: enrollment.id },
  });
  return tx.enrollment.update({
    where: { id: enrollment.id },
    data: {
      status: "cancelled",
      progressPercent: 0,
      startedAt: null,
      completedAt: null,
      lastActivityAt: null,
    },
  });
}

/**
 * Atomically checks a round's window/capacity before creating its enrollment.
 * Serializable conflicts (the last-seat race) are retried a bounded number
 * of times; the retry re-reads the count and so answers ROUND_FULL to the
 * losers. Exhausted retries return ENROLLMENT_BUSY (QA round 2 F8).
 */
export async function enrollInRound(args) {
  try {
    return await withDeadlockRetry(() => enrollInRoundOnce(args), { attempts: 4 });
  } catch (error) {
    if (isRetryableTransactionError(error)) return { error: "ENROLLMENT_BUSY" };
    throw error;
  }
}

async function enrollInRoundOnce({
  prisma,
  organizationId,
  userId,
  courseId,
  cohortId,
  now = new Date(),
}) {
  const { evaluateRoundAvailability, initialEnrollmentStatus, reservesSeat } =
    await import("./enrollment.js");
  return prisma.$transaction(
    async (tx) => {
      const round = await tx.cohorts.findFirst({
        where: {
          id: cohortId,
          course_id: courseId,
          organization_id: organizationId,
          status: "open",
        },
        include: { courses: { select: { requiresApproval: true } } },
      });
      if (!round) return { error: "REGISTRATION_CLOSED" };
      const existing = await tx.enrollment.findUnique({
        where: {
          userId_courseId_organization_id: {
            userId,
            courseId,
            organization_id: organizationId,
          },
        },
      });
      // A rejected request stays rejected until an admin resets it (QA round 2 F23).
      if (existing?.status === "rejected") return { error: "ENROLLMENT_REJECTED" };
      if (existing?.status === "suspended") return { error: "ENROLLMENT_SUSPENDED" };
      const enrolledCount = await tx.enrollment.count({
        where: {
          cohort_id: cohortId,
          status: { in: ["enrolled", "in_progress", "pending"] },
        },
      });
      const countForNewSeat =
        existing && reservesSeat(existing.status)
          ? enrolledCount - 1
          : enrolledCount;
      const availability = evaluateRoundAvailability(
        round,
        countForNewSeat,
        now,
      );
      if (!availability.allowed) return { error: availability.code };
      const enrollment = await tx.enrollment.upsert({
        where: {
          userId_courseId_organization_id: {
            userId,
            courseId,
            organization_id: organizationId,
          },
        },
        update: {
          cohort_id: cohortId,
          status: initialEnrollmentStatus(round.courses.requiresApproval),
          progressPercent: 0,
          startedAt: null,
          completedAt: null,
          lastActivityAt: null,
        },
        create: {
          userId,
          courseId,
          cohort_id: cohortId,
          organization_id: organizationId,
          status: initialEnrollmentStatus(round.courses.requiresApproval),
        },
      });
      return { enrollment };
    },
    { isolationLevel: "Serializable" },
  );
}
