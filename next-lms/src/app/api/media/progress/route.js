import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { findActiveMediaEnrollment, isPrivileged } from "@/lib/media/access";
import { completeBoundCourse } from "@/lib/media/completion";
import { idFrom, json, jsonError } from "@/lib/media/http";
import { updateProgress } from "@/lib/media/service";
import { mediaError } from "@/lib/media/validators";
import { creditLearningTime } from "@/lib/server/learning-time";
import { takeRateLimitToken } from "@/lib/server/rate-limit";

// The player saves about every 15 s plus pause/end/switch flushes.
const PROGRESS_RATE = { windowMs: 60_000, maxAttempts: 12 };

const ACCESS_MESSAGES = {
  PENDING_APPROVAL: "การลงทะเบียนยังรอการอนุมัติ",
  LEARN_WINDOW_NOT_STARTED: "ยังไม่ถึงช่วงเวลาเรียนของรอบนี้",
  LEARN_WINDOW_EXPIRED: "หมดช่วงเวลาเรียนของรอบนี้แล้ว",
};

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
    if (!isPrivileged(session)) {
      const access = await findActiveMediaEnrollment({ userId: session.uid, mediaCourseId, courseId });
      if (!access.allowed) {
        throw mediaError(access.reason in ACCESS_MESSAGES ? access.reason : "FORBIDDEN", ACCESS_MESSAGES[access.reason] || "ต้องลงทะเบียนหลักสูตรนี้ก่อน", 403);
      }
    }
    if (
      !Number.isFinite(Number(body.position)) ||
      !Number.isFinite(Number(body.watchedDelta)) ||
      Number(body.watchedDelta) < 0 ||
      Number(body.position) < 0
    )
      throw mediaError("INVALID_PROGRESS", "position and watchedDelta are required");
    // The media row, report projection, enrollment completion, and certificate
    // gate must commit together. A retry is safe because every write is an
    // upsert or a monotonic update.
    const result = await prisma.$transaction(async (tx) => {
      const saved = await updateProgress({
        userId: session.uid,
        mediaCourseId,
        mediaItemId,
        position: body.position,
        watchedDelta: body.watchedDelta,
        durationSec: body.duration,
      }, tx);
      if (saved.courseCompleted)
        await completeBoundCourse({ userId: session.uid, mediaCourseId }, tx);
      return saved;
    });
    // Dashboard learning minutes: the same credited seconds the clip got, so
    // an inflated claim inflates neither. Best effort, outside the progress
    // transaction.
    await creditLearningTime(prisma, {
      userId: session.uid,
      watchedDelta: result.creditedSeconds,
    }).catch((error) =>
      console.error("[media/progress] learning time credit failed", {
        name: error?.name,
        code: error?.code,
      }),
    );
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
    return jsonError(e);
  }
}
