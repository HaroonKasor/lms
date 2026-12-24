import prisma from "@/lib/prisma";
import {
  clampProgressPosition,
  creditedWatchSeconds,
  isCourseCompleted,
  isItemWatched,
  MAX_PROGRESS_POSITION,
  mediaProjectionSection,
} from "./progress";
import { mediaError } from "./validators";
import { MEDIA_ITEM_SELECT } from "./projections";
import { findActiveMediaEnrollment } from "./access";

export async function createMediaItem(data, db = prisma) {
  return db.mediaItem.create({
    data: {
      ...data,
      transcript: {
        create: { source: data.type === "YOUTUBE" ? "YOUTUBE" : "AI", status: "QUEUED" },
      },
    },
    select: MEDIA_ITEM_SELECT,
  });
}

export async function deleteMediaItem(id, db = prisma) {
  const uses = await db.mediaCourseItem.findMany({
    where: { mediaItemId: id },
    include: { mediaCourse: { select: { id: true, title: true } } },
  });
  if (uses.length)
    throw mediaError(
      "MEDIA_IN_USE",
      "Media item is used by a media course",
      409,
      { courses: uses.map((row) => row.mediaCourse) },
    );
  return db.mediaItem.delete({ where: { id } });
}

export async function updateProgress(
  { userId, mediaCourseId, mediaItemId, position, watchedDelta, durationSec, lockedEnrollment, now = new Date() },
  db = prisma,
) {
  const [course, item, previous] = await Promise.all([
    db.mediaCourse.findUnique({
      where: { id: mediaCourseId },
      include: {
        items: {
          orderBy: { sortOrder: "asc" },
          include: { mediaItem: { select: { durationSec: true } } },
        },
      },
    }),
    db.mediaItem.findUnique({ where: { id: mediaItemId }, select: { durationSec: true } }),
    db.mediaProgress.findUnique({
      where: {
        userId_mediaCourseId_mediaItemId: {
          userId,
          mediaCourseId,
          mediaItemId,
        },
      },
    }),
  ]);
  if (
    !course ||
    !item ||
    !course.items.some(
      (entry) => String(entry.mediaItemId) === String(mediaItemId),
    )
  )
    throw mediaError("NOT_FOUND", "Media course item not found", 404);
  if (lockedEnrollment === null) {
    // Staff preview access does not accrue credit that a later approval could inherit.
    return {
      progress: previous || { mediaItemId, watchedSeconds: 0, maxPositionSec: 0, completed: false },
      courseCompleted: false, courseProgressPercent: 0, creditedSeconds: 0,
    };
  }
  // The server's duration wins. A client-reported one is only a fallback for
  // items without a stored duration (documented residual risk).
  const storedDuration = Number(item.durationSec);
  const reportedDuration = Number(durationSec);
  const effectiveDuration = storedDuration > 0 ? storedDuration
    : Number.isFinite(reportedDuration) ? Math.min(MAX_PROGRESS_POSITION, Math.max(0, reportedDuration)) : 0;
  // Never trust watchedDelta as-is: credit at most the wall-clock time since
  // this learner's previous beacon for this clip (+ tolerance), and at most
  // the clip length.
  const creditedSeconds = creditedWatchSeconds({
    watchedDelta,
    previousAt: previous?.updatedAt || null,
    now,
    durationSec: effectiveDuration,
  });
  const maxPositionSec = clampProgressPosition({
    seekPolicy: course.seekPolicy,
    previousMax: previous?.maxPositionSec,
    position,
    watchedDelta: creditedSeconds,
    durationSec: effectiveDuration,
  });
  const watchedSeconds = Math.max(0, Number(previous?.watchedSeconds || 0) + creditedSeconds);
  const completed =
    Boolean(previous?.completed) ||
    isItemWatched({ maxPositionSec, watchedSeconds, durationSec: effectiveDuration });
  const row = await db.mediaProgress.upsert({
    where: {
      userId_mediaCourseId_mediaItemId: { userId, mediaCourseId, mediaItemId },
    },
    create: {
      userId,
      mediaCourseId,
      mediaItemId,
      watchedSeconds: Math.floor(watchedSeconds),
      maxPositionSec: Math.floor(maxPositionSec),
      completed,
    },
    update: {
      watchedSeconds: Math.floor(watchedSeconds),
      maxPositionSec: Math.floor(maxPositionSec),
      completed,
    },
  });
  const all = await db.mediaProgress.findMany({
    where: { userId, mediaCourseId },
  });
  const courseCompleted = isCourseCompleted({
    items: course.items,
    progress: all,
    completionMode: course.completionMode,
    completionPercent: course.completionPercent,
  });
  const courseProgressPercent = mediaCourseProgressPercent(course.items, all);
  await syncBoundCourseProgress({
    db,
    userId,
    mediaCourseId,
    currentProgress: row,
    lockedEnrollment,
    courseCompleted,
    courseProgressPercent,
    durationSec: effectiveDuration,
  });
  return {
    progress: row,
    courseCompleted,
    courseProgressPercent,
    creditedSeconds,
  };
}

/** A duration-weighted, monotonic course percentage for reporting. */
export function mediaCourseProgressPercent(items = [], progress = []) {
  if (!items.length) return 0;
  const byItemId = new Map(progress.map((row) => [String(row.mediaItemId), row]));
  let watched = 0;
  let duration = 0;
  for (const item of items) {
    const row = byItemId.get(String(item.mediaItemId || item.id));
    const itemDuration = Math.max(0, Number(item?.mediaItem?.durationSec || 0));
    if (itemDuration > 0) {
      duration += itemDuration;
      watched += Math.min(itemDuration, Math.max(0, Number(row?.maxPositionSec || 0)));
    } else if (row?.completed) {
      // Old imported items may have no duration. Treat a completed one equally.
      duration += 1;
      watched += 1;
    }
  }
  if (!duration) return 0;
  return Math.max(0, Math.min(100, Math.round((watched / duration) * 10000) / 100));
}

/**
 * Projects player progress into the legacy report store. A media course has no
 * per-item Section relation yet, so its first active course section represents
 * the player as one reportable learning unit.
 */
export async function syncBoundCourseProgress({
  db,
  userId,
  mediaCourseId,
  currentProgress,
  lockedEnrollment,
  courseCompleted,
  courseProgressPercent,
  durationSec,
}) {
  const boundCourse = await db.course.findFirst({
    where: { mediaCourseId },
    select: {
      id: true,
      sections: {
        where: { isActive: true },
        orderBy: [{ orderNo: "asc" }, { id: "asc" }],
        select: { id: true, sectionType: true, lessonPackageId: true, bookId: true },
      },
    },
  });
  // Never the package/book/quiz section: those complete by their own rules.
  const section = mediaProjectionSection(boundCourse?.sections);
  if (!boundCourse || !section) return null;

  const enrollment = lockedEnrollment === undefined
    ? (await findActiveMediaEnrollment({ userId, mediaCourseId, courseId: boundCourse.id }, db)).enrollment
    : lockedEnrollment;
  if (!enrollment || String(enrollment.courseId) !== String(boundCourse.id)) return null;

  const nextPercent = courseCompleted ? 100 : Math.max(
    Number(enrollment.progressPercent || 0),
    Number(courseProgressPercent || 0),
  );
  const now = new Date();
  await db.learningProgress.upsert({
    where: { enrollmentId_sectionId: { enrollmentId: enrollment.id, sectionId: section.id } },
    create: {
      enrollmentId: enrollment.id,
      courseId: boundCourse.id,
      sectionId: section.id,
      status: courseCompleted ? "completed" : "in_progress",
      progressPercent: nextPercent,
      success: courseCompleted,
      completion: courseCompleted,
      currentTime: Number(currentProgress?.maxPositionSec || 0),
      duration: Number(durationSec || 0) || null,
    },
    update: {
      status: courseCompleted ? "completed" : "in_progress",
      progressPercent: nextPercent,
      success: courseCompleted,
      completion: courseCompleted,
      currentTime: Number(currentProgress?.maxPositionSec || 0),
      duration: Number(durationSec || 0) || null,
    },
  });
  await db.enrollment.update({
    where: { id_courseId: { id: enrollment.id, courseId: boundCourse.id } },
    data: {
      // completeBoundCourse owns the completed transition and certificate
      // policy. Keeping this in-progress until it runs avoids bypassing a
      // required questionnaire on the same transaction.
      status: enrollment.status === "enrolled" ? "in_progress" : enrollment.status,
      progressPercent: nextPercent,
      startedAt: enrollment.startedAt || now,
      lastActivityAt: now,
    },
  });
  return { enrollmentId: enrollment.id, sectionId: section.id, progressPercent: nextPercent };
}
