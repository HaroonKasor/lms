import prisma from "@/lib/prisma";
import { isPublicCourse, PUBLIC_VISIBILITY_SELECT } from "@/lib/server/public-catalogue";
import { lockCompletionEnrollment } from "@/lib/server/learning-db";
import { resolveLegacyStatus } from "@/lib/server/enrollment-status";
import { mediaError } from "@/lib/media/validators";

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

const MEDIA_ENROLLMENT_SELECT = {
  id: true, userId: true, courseId: true, status: true, progressPercent: true, startedAt: true,
  completedAt: true, learningStartAt: true, learningEndAt: true,
  cohorts: { select: { start_at: true, end_at: true } },
  courses: { select: { compatAutoApprove: true, mediaCourseId: true } },
};

function evaluateBoundMediaEnrollment(enrollment, now) {
  return evaluateMediaEnrollment(enrollment, {
    autoApproveByCourseId: { [enrollment.courseId]: enrollment.courses?.compatAutoApprove },
    now,
  });
}

/**
 * The caller's active enrolment in the course bound to this media course
 * (Course.mediaCourseId is unique, so there is at most one). `courseId`, when
 * given, must be that course. Returns { allowed, reason, enrollment }.
 */
export async function findActiveMediaEnrollment({ userId, mediaCourseId, courseId = null, now = new Date() }, db = prisma) {
  if (!userId || !mediaCourseId) return { allowed: false, reason: "NOT_ENROLLED", enrollment: null };
  const enrollment = await db.enrollment.findFirst({
    where: {
      userId,
      status: { in: CANDIDATE_STATUSES },
      courses: { mediaCourseId, ...(courseId ? { id: courseId } : {}) },
    },
    select: MEDIA_ENROLLMENT_SELECT,
  });
  if (!enrollment) {
    const pending = await db.enrollment.findFirst({
      where: { userId, status: "pending", courses: { mediaCourseId, ...(courseId ? { id: courseId } : {}) } },
      select: { id: true },
    });
    return { allowed: false, reason: pending ? "PENDING_APPROVAL" : "NOT_ENROLLED", enrollment: null };
  }
  const decision = evaluateBoundMediaEnrollment(enrollment, now);
  return { ...decision, enrollment: decision.allowed ? enrollment : null };
}

/** Lock learner progress before touching clips or report projections. */
export async function lockActiveMediaEnrollment(args, tx) {
  const access = await findActiveMediaEnrollment(args, tx);
  if (!access.allowed) return null;
  const current = await lockCompletionEnrollment(tx, access.enrollment.id);
  if (!current) return null;
  const row = await tx.enrollment.findUnique({
    where: { id: access.enrollment.id },
    select: MEDIA_ENROLLMENT_SELECT,
  });
  if (!row || String(row.courses.mediaCourseId) !== String(args.mediaCourseId)) return null;
  const enrollment = { ...row, ...current };
  return evaluateBoundMediaEnrollment(enrollment, args.now).allowed ? enrollment : null;
}

/** Backward-compatible boolean form (optional courseId). */
export async function assertMediaCourseEnrollment({ userId, mediaCourseId, courseId = null, now }) {
  return (await findActiveMediaEnrollment({ userId, mediaCourseId, courseId, now })).allowed;
}

const MEDIA_COURSE_ACCESS_SELECT = { id: true, createdById: true, learningStart: true, learningEnd: true };

function isWithinMediaCourseWindow(course, now) {
  return Boolean(course) &&
    (!course.learningStart || new Date(course.learningStart) <= now) &&
    (!course.learningEnd || new Date(course.learningEnd) >= now);
}

async function mediaCourseAccess({ session, mediaCourse, courseId = null, now }) {
  if (!mediaCourse) return { allowed: false, reason: "NOT_FOUND" };
  if (canManageOwned(session, mediaCourse)) return { allowed: true, reason: null };
  if (isPrivileged(session) && mediaCourse.course?.course_instructors?.length &&
      (!courseId || String(mediaCourse.course.id) === String(courseId))) {
    return { allowed: true, reason: null };
  }
  const access = await findActiveMediaEnrollment({ userId: session?.uid, mediaCourseId: mediaCourse.id, courseId, now });
  if (!access.allowed) return access;
  if (!isWithinMediaCourseWindow(mediaCourse, now)) return { allowed: false, reason: "NOT_AVAILABLE" };
  return { allowed: true, reason: null };
}

const ACCESS_MESSAGES = {
  PENDING_APPROVAL: "การลงทะเบียนยังรอการอนุมัติ",
  LEARN_WINDOW_NOT_STARTED: "ยังไม่ถึงช่วงเวลาเรียนของรอบนี้",
  LEARN_WINDOW_EXPIRED: "หมดช่วงเวลาเรียนของรอบนี้แล้ว",
  NOT_AVAILABLE: "คอร์สสื่อนี้ยังไม่เปิดให้เรียนในช่วงเวลานี้",
  FORBIDDEN: "คุณไม่มีสิทธิ์เข้าถึงคอร์สสื่อนี้",
};

/** Authorize before loading player content or saving progress. */
export async function requireMediaCourseAccess({ session, mediaCourseId, courseId = null, now = new Date() }) {
  const mediaCourse = await prisma.mediaCourse.findUnique({
    where: { id: mediaCourseId },
    select: {
      ...MEDIA_COURSE_ACCESS_SELECT,
      ...(isPrivileged(session) && !session.isAdmin ? {
        course: { select: { id: true, course_instructors: { where: { userId: session.uid }, select: { userId: true }, take: 1 } } },
      } : {}),
    },
  });
  const access = await mediaCourseAccess({ session, mediaCourse, courseId, now });
  if (access.allowed) return;
  if (access.reason === "NOT_FOUND") throw mediaError("NOT_FOUND", "ไม่พบคอร์สสื่อนี้", 404);
  const code = Object.hasOwn(ACCESS_MESSAGES, access.reason) ? access.reason : "FORBIDDEN";
  throw mediaError(code, ACCESS_MESSAGES[code], 403);
}

export async function canPlayMedia({
  session,
  mediaItemId,
  mediaCourseId = null,
  mediaItem = null,
  now = new Date(),
}) {
  if (!session?.uid) {
    // Anonymous previews are the first clip of a public course with an active
    // preview section, and remain subject to the media course learning window.
    const links = await prisma.mediaCourseItem.findMany({
      where: {
        mediaItemId,
        ...(mediaCourseId ? { mediaCourseId } : {}),
        mediaCourse: {
          course: {
            sections: { some: { isPreview: true, isActive: true } },
          },
        },
      },
      select: {
        mediaCourseId: true,
        mediaCourse: { select: { ...MEDIA_COURSE_ACCESS_SELECT, course: { select: { ...PUBLIC_VISIBILITY_SELECT } } } },
      },
      take: 20,
    });
    for (const link of links) {
      if (!isPublicCourse(link.mediaCourse?.course) || !isWithinMediaCourseWindow(link.mediaCourse, now)) continue;
      const first = await prisma.mediaCourseItem.findFirst({
        where: { mediaCourseId: link.mediaCourseId },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { mediaItemId: true },
      });
      if (first && String(first.mediaItemId) === String(mediaItemId)) return true;
    }
    return false;
  }
  const linkScope = { mediaItemId, ...(mediaCourseId ? { mediaCourseId } : {}) };
  if (isPrivileged(session)) {
    // Admins and item owners may preview directly from the media library.
    // Explicit course access still requires the item to belong to that course.
    if (!mediaCourseId) {
      if (session.isAdmin) return true;
      const item = mediaItem || await prisma.mediaItem.findUnique({ where: { id: mediaItemId }, select: { createdById: true } });
      if (canManageOwned(session, item)) return true;
    }
    // Filter by ownership or assignment before looking up a link, so a clip
    // shared across many courses cannot hide a course this instructor manages.
    const managedLink = await prisma.mediaCourseItem.findFirst({
      where: {
        ...linkScope,
        ...(!session.isAdmin ? { mediaCourse: { OR: [
          { createdById: session.uid },
          { course: { course_instructors: { some: { userId: session.uid } } } },
        ] } } : {}),
      },
      select: { mediaCourseId: true },
    });
    if (managedLink) return true;
  }
  // Instructors may also be enrolled as learners. Apply the same enrollment
  // and learning-window rules to that access path for every authenticated user.
  const links = await prisma.mediaCourseItem.findMany({
    where: {
      ...linkScope,
      mediaCourse: { course: { enrollments: { some: { userId: session.uid } } } },
    },
    select: { mediaCourse: { select: MEDIA_COURSE_ACCESS_SELECT } },
    take: 20,
  });
  for (const link of links) {
    if ((await mediaCourseAccess({ session, mediaCourse: link.mediaCourse, now })).allowed) return true;
  }
  return false;
}
