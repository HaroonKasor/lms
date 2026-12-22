import prisma from "@/lib/prisma";
import { isPublicCourse, PUBLIC_VISIBILITY_SELECT } from "@/lib/server/public-catalogue";
import { getCourseCompatMaps } from "@/lib/server/compat-db";
import { resolveLegacyStatus } from "@/lib/server/enrollment-status";

export function isPrivileged(session) {
  return (
    Boolean(session?.isAdmin) ||
    String(session?.role || "").toLowerCase() === "instructor"
  );
}

export function canManageOwned(session, record) {
  return (
    Boolean(session?.isAdmin) ||
    (String(session?.role || "").toLowerCase() === "instructor" &&
      String(record?.createdById) === String(session?.uid))
  );
}

// DB statuses that can be active. `enrolled` is only active when it is not a
// legacy request still waiting for approval (resolveLegacyStatus → PENDING).
const CANDIDATE_STATUSES = ["enrolled", "in_progress", "completed"];

/**
 * Pure decision for one enrolment row (with cohorts start/end):
 * { allowed, reason } where reason is null | PENDING_APPROVAL |
 * LEARN_WINDOW_NOT_STARTED | LEARN_WINDOW_EXPIRED | NOT_ACTIVE.
 * Completed learners may re-watch after the window closes.
 */
export function evaluateMediaEnrollment(enrollment, { autoApproveByCourseId = {}, now = new Date() } = {}) {
  if (!enrollment) return { allowed: false, reason: "NOT_ENROLLED" };
  const status = String(enrollment.status || "").toLowerCase();
  // A request still waiting for approval says so (P7-BUG-003).
  if (status === "pending") return { allowed: false, reason: "PENDING_APPROVAL" };
  if (!CANDIDATE_STATUSES.includes(status)) return { allowed: false, reason: "NOT_ACTIVE" };
  if (status === "enrolled" && resolveLegacyStatus(enrollment, autoApproveByCourseId) === "PENDING") {
    return { allowed: false, reason: "PENDING_APPROVAL" };
  }
  if (status === "completed") return { allowed: true, reason: null };
  const start = enrollment.learningStartAt || enrollment.cohorts?.start_at || null;
  const end = enrollment.learningEndAt || enrollment.cohorts?.end_at || null;
  if (start && new Date(start).getTime() > now.getTime()) return { allowed: false, reason: "LEARN_WINDOW_NOT_STARTED" };
  if (end && new Date(end).getTime() < now.getTime()) return { allowed: false, reason: "LEARN_WINDOW_EXPIRED" };
  return { allowed: true, reason: null };
}

/**
 * The caller's active enrolment in the course bound to this media course
 * (Course.mediaCourseId is unique, so there is at most one). `courseId`, when
 * given, must be that course. Returns { allowed, reason, enrollment }.
 */
export async function findActiveMediaEnrollment({ userId, mediaCourseId, courseId = null, now = new Date() }) {
  if (!userId || !mediaCourseId) return { allowed: false, reason: "NOT_ENROLLED", enrollment: null };
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      userId,
      status: { in: CANDIDATE_STATUSES },
      courses: { mediaCourseId, ...(courseId ? { id: courseId } : {}) },
    },
    select: {
      id: true,
      userId: true,
      courseId: true,
      status: true,
      progressPercent: true,
      startedAt: true,
      completedAt: true,
      learningStartAt: true,
      learningEndAt: true,
      cohorts: { select: { start_at: true, end_at: true } },
    },
  });
  if (!enrollment) {
    const pending = await prisma.enrollment.findFirst({
      where: { userId, status: "pending", courses: { mediaCourseId, ...(courseId ? { id: courseId } : {}) } },
      select: { id: true },
    });
    return { allowed: false, reason: pending ? "PENDING_APPROVAL" : "NOT_ENROLLED", enrollment: null };
  }
  let autoApproveByCourseId = {};
  if (enrollment.status === "enrolled") {
    autoApproveByCourseId = (await getCourseCompatMaps([enrollment.courseId]))?.autoApproveByCourseId || {};
  }
  const decision = evaluateMediaEnrollment(enrollment, { autoApproveByCourseId, now });
  return { ...decision, enrollment: decision.allowed ? enrollment : null };
}

/** Backward-compatible boolean form (optional courseId). */
export async function assertMediaCourseEnrollment({ userId, mediaCourseId, courseId = null, now }) {
  return (await findActiveMediaEnrollment({ userId, mediaCourseId, courseId, now })).allowed;
}

export async function canPlayMedia({
  session,
  mediaItemId,
  mediaCourseId = null,
  mediaItem = null,
}) {
  if (session?.isAdmin) return true;
  // Staff access is not a blanket bypass: an instructor may stream only a
  // media item they own.  Callers that already loaded it pass the allowlisted
  // owner record, avoiding a second query.
  if (String(session?.role || "").toLowerCase() === "instructor") {
    const record = mediaItem || await prisma.mediaItem.findUnique({ where: { id: mediaItemId }, select: { createdById: true } });
    return canManageOwned(session, record);
  }
  if (!session?.uid) {
    // QA round 2 F7: a preview section used to open EVERY clip of the media
    // course to anonymous visitors. Media items have no preview flag of their
    // own, so the preview is exactly the course's FIRST clip (lowest sortOrder,
    // then id) of a public course with an active preview section.
    const links = await prisma.mediaCourseItem.findMany({
      where: {
        mediaItemId,
        mediaCourse: {
          course: {
            sections: { some: { isPreview: true, isActive: true } },
          },
        },
      },
      select: {
        mediaCourseId: true,
        mediaCourse: { select: { course: { select: { ...PUBLIC_VISIBILITY_SELECT } } } },
      },
      take: 20,
    });
    for (const link of links) {
      if (!isPublicCourse(link.mediaCourse?.course)) continue;
      const first = await prisma.mediaCourseItem.findFirst({
        where: { mediaCourseId: link.mediaCourseId },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { mediaItemId: true },
      });
      if (first && String(first.mediaItemId) === String(mediaItemId)) return true;
    }
    return false;
  }
  if (mediaCourseId)
    return assertMediaCourseEnrollment({ userId: session.uid, mediaCourseId });
  // No media course given: any media course holding this item that the
  // learner may actively watch.
  const links = await prisma.mediaCourseItem.findMany({
    where: { mediaItemId, mediaCourse: { course: { enrollments: { some: { userId: session.uid } } } } },
    select: { mediaCourseId: true },
    take: 20,
  });
  for (const link of links) {
    if (await assertMediaCourseEnrollment({ userId: session.uid, mediaCourseId: link.mediaCourseId })) return true;
  }
  return false;
}
