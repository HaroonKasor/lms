import prisma from "@/lib/prisma";
import { COURSE_CERTIFICATE_SELECT, ROUND_CERTIFICATE_SELECT, isAuthoringCertificateCourse, issueCompletionCertificate, resolveCourseCertificatePolicy } from "@/lib/course-authoring/completion-certificate";
import { evaluateMediaEnrollment, lockActiveMediaEnrollment } from './access';
import { recordCourseCompleted } from '@/lib/server/learning-db';
import { getSectionCompatMaps } from '@/lib/server/compat-db';
import { resolveEffectiveCertificateConfig } from '@/lib/server/section-runtime';
import { isCourseCompleted, mediaProjectionSection } from "./progress";

const ENROLLMENT_SELECT = {
  id: true, userId: true, courseId: true, organization_id: true,
  courses: { select: { ...COURSE_CERTIFICATE_SELECT, title: true, compatAutoApprove: true, mediaCourseId: true } },
  cohorts: { select: { ...ROUND_CERTIFICATE_SELECT, start_at: true, end_at: true } },
  organization_users: { select: { users: { select: { id: true, username: true, profile: { select: { firstName: true, lastName: true } } } } } },
};

/** Whether the learner's player progress meets the media course's own completion rule. */
export async function mediaPlayerCompleted({ userId, mediaCourseId }, db = prisma) {
  const [course, progress] = await Promise.all([
    db.mediaCourse.findUnique({
      where: { id: mediaCourseId },
      select: { completionMode: true, completionPercent: true, items: { select: { mediaItemId: true } } },
    }),
    db.mediaProgress.findMany({ where: { userId, mediaCourseId }, select: { mediaItemId: true, completed: true } }),
  ]);
  if (!course) return false;
  return isCourseCompleted({ items: course.items, progress, completionMode: course.completionMode, completionPercent: course.completionPercent });
}

// The clips are only one part of a bound course. Same rule as
// recomputeLegacyCourse: a published quiz (or quiz section) must have been
// passed, and every other trackable section (lesson package, book, ...) must
// already be completed. The section the player is projected
// onto is the clips themselves.
async function otherTrackablesDone(tx, enrollment) {
  const [sections, publishedQuizzes] = await Promise.all([
    tx.section.findMany({
      where: { courseId: enrollment.courseId, isActive: true },
      select: { id: true, sectionType: true, lessonPackageId: true, bookId: true },
      orderBy: [{ orderNo: "asc" }, { id: "asc" }],
    }),
    tx.quiz.count({ where: { courseId: enrollment.courseId, status: "published" } }),
  ]);
  const trackable = sections.filter((section) => String(section.sectionType || "").toLowerCase() !== "quiz");
  // A course with a quiz also needs a passed quiz (security review M5): a pass
  // made before the clips were finished completes the course here.
  if (publishedQuizzes > 0 || trackable.length !== sections.length) {
    const passed = await tx.quizAttempt.count({ where: { enrollmentId: enrollment.id, passed: true, quizzes: { courseId: enrollment.courseId, status: "published" } } });
    if (passed === 0) return false;
  }
  const player = mediaProjectionSection(sections);
  const others = trackable.filter((section) => String(section.id) !== String(player?.id));
  if (others.length === 0) return true;
  const done = await tx.learningProgress.count({
    where: { enrollmentId: enrollment.id, sectionId: { in: others.map((section) => section.id) }, status: "completed" },
  });
  return done === others.length;
}

// MediaCourse completion intentionally reuses the course/enrollment state that powers
// the existing certificate and reporting hooks. Certificate issuance stays centralized
// in the enrollment completion flow rather than duplicating its policy here.
// Only open enrolments complete: a cancelled, pending, rejected, dropped or
// suspended one never does.
export async function completeBoundCourse(
  { userId, mediaCourseId, lockedEnrollment },
  db = prisma,
) {
  const complete = async (tx) => {
    const current = lockedEnrollment === undefined
      ? await lockActiveMediaEnrollment({ userId, mediaCourseId }, tx)
      : lockedEnrollment;
    if (!current || current.status === "completed") return null;
    const enrollment = await tx.enrollment.findUnique({
      where: { id: current.id },
      select: ENROLLMENT_SELECT,
    });
    if (!enrollment || String(enrollment.courses.mediaCourseId) !== String(mediaCourseId)) return null;
    const allowed = () => evaluateMediaEnrollment({ ...enrollment, ...current }, {
      autoApproveByCourseId: { [enrollment.courseId]: enrollment.courses.compatAutoApprove },
    }).allowed;
    if (!allowed() || !await otherTrackablesDone(tx, enrollment)) return null;

    const policy = await mediaCertificatePolicy(tx, enrollment);
    if (!allowed()) return null;
    const completed = await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { status: "completed", completedAt: current.completedAt || new Date(), progressPercent: 100 },
      select: { id: true, status: true, completedAt: true, progressPercent: true },
    });
    await issueCompletionCertificate(tx, { ...enrollment, ...completed }, policy);
    if (!current.completedAt) {
      await recordCourseCompleted(tx, {
        organizationId: enrollment.organization_id, enrollmentId: enrollment.id,
        courseId: enrollment.courseId, userId, courseTitle: enrollment.courses.title,
      });
    }
    return completed;
  };
  return db.$transaction ? db.$transaction(complete, { isolationLevel: "ReadCommitted" }) : complete(db);
}

// The shared authoring resolver needs no DB access. Read legacy section
// settings through the transaction that already holds the enrollment lock.
async function mediaCertificatePolicy(tx, { courseId, courses: course, cohorts: round }) {
  if (isAuthoringCertificateCourse(course, round)) return resolveCourseCertificatePolicy({ course, round });

  const sectionId = mediaProjectionSection(await tx.section.findMany({
    where: { courseId, isActive: true },
    select: { id: true, sectionType: true, lessonPackageId: true, bookId: true },
    orderBy: [{ orderNo: "asc" }, { id: "asc" }],
  }))?.id ?? null;
  const maps = sectionId ? await getSectionCompatMaps([sectionId], tx) : null;
  const config = resolveEffectiveCertificateConfig({
    courseHasCertificate: course.hasCertificate,
    courseCertificateMode: course.certificateMode,
    sectionId,
    sectionSettingsBySectionId: maps?.sectionSettingsBySectionId || {},
  });
  return { source: 'legacy', required: Boolean(config.required), mode: config.required ? config.mode : 'none' };
}
