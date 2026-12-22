import prisma from "@/lib/prisma";
import { isAuthoringCertificateCourse, issueCompletionCertificate, resolveCourseCertificatePolicy } from "@/lib/course-authoring/completion-certificate";
import { isCourseCompleted, mediaProjectionSection } from "./progress";

const OPEN_STATUSES = ["enrolled", "in_progress"];
const ENROLLMENT_INCLUDE = { courses: { include: { questionnaire: true } }, cohorts: true, organization_users: { include: { users: { select: { id: true, username: true, email: true, profile: { select: { firstName: true, lastName: true } } } } } } };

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
  { userId, mediaCourseId },
  db = prisma,
) {
  const complete = async (tx) => {
    const enrollments = await tx.enrollment.findMany({
      where: { userId, courses: { mediaCourseId }, status: { in: OPEN_STATUSES } },
      include: ENROLLMENT_INCLUDE,
    });
    let last = null;
    for (const enrollment of enrollments) {
      if (!await otherTrackablesDone(tx, enrollment)) continue;
      const completed = await tx.enrollment.update({
        where: { id_courseId: { id: enrollment.id, courseId: enrollment.courseId } },
        data: { status: "completed", completedAt: new Date(), progressPercent: 100 },
        include: ENROLLMENT_INCLUDE,
      });
      // Same certificate decision as every other completion path (P7-BUG-004).
      // A legacy course's per-section setting is read from the player section.
      const sectionId = isAuthoringCertificateCourse(completed.courses, completed.cohorts)
        ? null
        : mediaProjectionSection(await tx.section.findMany({
          where: { courseId: completed.courseId, isActive: true },
          select: { id: true, sectionType: true, lessonPackageId: true, bookId: true },
          orderBy: [{ orderNo: "asc" }, { id: "asc" }],
        }))?.id ?? null;
      const policy = await resolveCourseCertificatePolicy({ course: completed.courses, round: completed.cohorts, sectionId });
      await issueCompletionCertificate(tx, completed, policy);
      last = completed;
    }
    return last;
  };
  return db.$transaction ? db.$transaction(complete) : complete(db);
}
