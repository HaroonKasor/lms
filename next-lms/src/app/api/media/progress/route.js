import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { lockActiveMediaEnrollment, requireMediaCourseAccess } from "@/lib/media/access";
import { completeBoundCourse } from "@/lib/media/completion";
import { idFrom, json, jsonError } from "@/lib/media/http";
import { updateProgress } from "@/lib/media/service";
import { mediaError } from "@/lib/media/validators";
import { creditLearningTime } from "@/lib/server/learning-time";
import { takeRateLimitToken } from "@/lib/server/rate-limit";
import { codedError } from "@/lib/server/api-errors";
import { isProgressContentionError, isRetryableProgressError, PROGRESS_BUSY_MESSAGE, withDeadlockRetry, withProgressWriteQueue } from "@/lib/server/db-retry";
import { progressUnavailableResponse } from "@/lib/question-bank/errors";

// The player saves about every 15 s plus pause/end/switch flushes.
const PROGRESS_RATE = { windowMs: 60_000, maxAttempts: 12 };

/**
 * POST /api/media/progress {mediaCourseId, mediaItemId, position, watchedDelta, duration?, courseId?}
 * → {progress:{mediaItemId, watchedSeconds, maxPositionSec, completed}, courseCompleted, courseProgressPercent}
 * (phase3-player.md). watchedDelta is a claim; the server credits at most the
 * wall-clock time since the previous beacon for this clip.
 */
export async function POST(request) {
  try {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const rate = takeRateLimitToken({ key: `media-progress:${session.uid}`, ...PROGRESS_RATE });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: { code: "RATE_LIMITED", message: "บันทึกความคืบหน้าบ่อยเกินไป กรุณารอสักครู่" } },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
      );
    }
    const body = await json(request);
    // Strict JSON types: ids are numbers, never numeric strings (QA round 2 F17).
    for (const key of ["mediaCourseId", "mediaItemId", "courseId"]) {
      if (body[key] !== undefined && body[key] !== null && typeof body[key] !== "number") {
        throw mediaError("INVALID_ID", `${key} ต้องเป็นตัวเลข`);
      }
    }
    const mediaCourseId = idFrom(body.mediaCourseId, "media course id");
    const mediaItemId = idFrom(body.mediaItemId, "media item id");
    const courseId = body.courseId === undefined || body.courseId === null ? null : idFrom(body.courseId, "course id");
    // The media row, report projection, enrollment completion, and certificate
    // gate must commit together. A retry is safe because every write is an
    // upsert or a monotonic update.
    const result = await withProgressWriteQueue(`media:${session.uid}:${mediaCourseId}`, async () => {
      // A beacon waiting its turn does not repeat the course access reads.
      await requireMediaCourseAccess({ session, mediaCourseId, courseId });
      if (
        !Number.isFinite(Number(body.position)) ||
        !Number.isFinite(Number(body.watchedDelta)) ||
        Number(body.watchedDelta) < 0 ||
        Number(body.position) < 0
      )
        throw mediaError("INVALID_PROGRESS", "ตำแหน่งการเล่นและเวลาที่รับชมต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป");

      const saved = await withDeadlockRetry(() => prisma.$transaction(async (tx) => {
        const lockedEnrollment = await lockActiveMediaEnrollment({ userId: session.uid, mediaCourseId, courseId }, tx);
        const progress = await updateProgress({
          userId: session.uid,
          mediaCourseId,
          mediaItemId,
          position: body.position,
          watchedDelta: body.watchedDelta,
          durationSec: body.duration,
          lockedEnrollment,
        }, tx);
        if (progress.courseCompleted && lockedEnrollment)
          await completeBoundCourse({ userId: session.uid, mediaCourseId, lockedEnrollment }, tx);
        return progress;
      }, { isolationLevel: "ReadCommitted" }), { isRetryable: isRetryableProgressError });
      // Credit the same server-calculated seconds after the progress transaction commits.
      await creditLearningTime(prisma, {
        userId: session.uid,
        watchedDelta: saved.creditedSeconds,
      }).catch((error) =>
        console.error("[media/progress] learning time credit failed", {
          name: error?.name,
          code: error?.code,
        }),
      );
      return saved;
    });
    const row = result.progress;
    return NextResponse.json({
      progress: {
        mediaItemId: Number(row.mediaItemId),
        watchedSeconds: Number(row.watchedSeconds),
        maxPositionSec: Number(row.maxPositionSec),
        completed: Boolean(row.completed),
      },
      courseCompleted: Boolean(result.courseCompleted),
      courseProgressPercent: Number(result.courseProgressPercent),
    });
  } catch (e) {
    const unavailable = progressUnavailableResponse(e, "media/progress");
    if (unavailable) return unavailable;
    if (isProgressContentionError(e)) return codedError(409, "PROGRESS_BUSY", PROGRESS_BUSY_MESSAGE);
    return jsonError(e);
  }
}
