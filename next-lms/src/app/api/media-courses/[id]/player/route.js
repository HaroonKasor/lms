import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { findActiveMediaEnrollment, isPrivileged } from "@/lib/media/access";
import { idFrom, jsonError } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";

// Explicit allowlists: no file paths, owners, editors or provider errors.
const MEDIA_ITEM_SELECT = {
  id: true,
  title: true,
  description: true,
  type: true,
  youtubeId: true,
  durationSec: true,
  thumbnailPath: true,
  transcript: { select: { status: true, language: true, segments: true } },
};
const PROGRESS_SELECT = { mediaItemId: true, watchedSeconds: true, maxPositionSec: true, completed: true, updatedAt: true };

const ACCESS_MESSAGES = {
  PENDING_APPROVAL: "การลงทะเบียนยังรอการอนุมัติ",
  LEARN_WINDOW_NOT_STARTED: "ยังไม่ถึงช่วงเวลาเรียนของรอบนี้",
  LEARN_WINDOW_EXPIRED: "หมดช่วงเวลาเรียนของรอบนี้แล้ว",
};

const toId = (value) => (value === null || value === undefined ? null : Number(value));

function mapProgress(row) {
  return row ? {
    mediaItemId: toId(row.mediaItemId),
    watchedSeconds: Number(row.watchedSeconds || 0),
    maxPositionSec: Number(row.maxPositionSec || 0),
    completed: Boolean(row.completed),
    updatedAt: row.updatedAt,
  } : null;
}

/** GET /api/media-courses/:id/player[?courseId=] — the enrolled learner's player payload. */
export async function GET(request, { params }) {
  try {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const id = idFrom((await params).id);
    const courseParam = new URL(request.url).searchParams.get("courseId");
    const courseId = courseParam ? idFrom(courseParam, "course id") : null;
    // A missing media course is a 404 before any access decision (QA round 2 F21).
    const exists = await prisma.mediaCourse.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw mediaError("NOT_FOUND", "ไม่พบคอร์สสื่อนี้", 404);
    if (!isPrivileged(session)) {
      const access = await findActiveMediaEnrollment({ userId: session.uid, mediaCourseId: id, courseId });
      if (!access.allowed) {
        throw mediaError(access.reason in ACCESS_MESSAGES ? access.reason : "FORBIDDEN", ACCESS_MESSAGES[access.reason] || "ต้องลงทะเบียนหลักสูตรนี้ก่อน", 403);
      }
    }
    const course = await prisma.mediaCourse.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        coverPath: true,
        completionMode: true,
        completionPercent: true,
        seekPolicy: true,
        learningStart: true,
        learningEnd: true,
        items: {
          orderBy: { sortOrder: "asc" },
          select: { id: true, sortOrder: true, mediaItem: { select: MEDIA_ITEM_SELECT } },
        },
      },
    });
    if (!course) throw mediaError("NOT_FOUND", "Media course not found", 404);
    const now = new Date();
    if (
      (course.learningStart && course.learningStart > now) ||
      (course.learningEnd && course.learningEnd < now)
    )
      throw mediaError("NOT_AVAILABLE", "คอร์สสื่อนี้ยังไม่เปิดให้เรียนในช่วงเวลานี้", 403);
    const progressRows = await prisma.mediaProgress.findMany({
      where: { userId: session.uid, mediaCourseId: id },
      select: PROGRESS_SELECT,
    });
    const progress = progressRows.map(mapProgress);
    const progressByItemId = new Map(progress.map((row) => [String(row.mediaItemId), row]));
    const items = course.items.map((entry) => {
      const media = entry.mediaItem;
      const transcript = media?.transcript;
      return {
        id: toId(entry.id),
        sortOrder: entry.sortOrder,
        mediaItem: {
          id: toId(media.id),
          title: media.title,
          description: media.description ?? null,
          type: media.type,
          youtubeId: media.youtubeId ?? null,
          durationSec: media.durationSec ?? null,
          thumbnailPath: media.thumbnailPath ?? null,
        },
        progress: progressByItemId.get(String(media.id)) || null,
        transcript: transcript ? {
          status: transcript.status,
          language: transcript.language,
          // A player needs segments but never the provider failure detail.
          segments: transcript.status === "DONE" && Array.isArray(transcript.segments)
            ? transcript.segments : [],
        } : { status: "UNAVAILABLE", language: null, segments: [] },
        isNext: false,
      };
    });
    const resumeItem = items.find((entry) => entry.progress && !entry.progress.completed)
      || items.find((entry) => !entry.progress?.completed)
      || items[items.length - 1]
      || null;
    const resumeIndex = resumeItem ? items.findIndex((entry) => entry.id === resumeItem.id) : -1;
    const nextItem = resumeIndex >= 0 ? items.slice(resumeIndex + 1)
      .find((entry) => !entry.progress?.completed) || null : null;
    if (nextItem) nextItem.isNext = true;
    return NextResponse.json({
      apiVersion: 1,
      course: {
        id: toId(course.id),
        title: course.title,
        description: course.description,
        coverPath: course.coverPath,
        completionMode: course.completionMode,
        completionPercent: course.completionPercent,
      },
      items,
      progress,
      seekPolicy: course.seekPolicy,
      noSkip: course.seekPolicy === "NO_SKIP_UNWATCHED",
      resume: resumeItem ? {
        mediaCourseItemId: resumeItem.id,
        mediaItemId: resumeItem.mediaItem.id,
        positionSec: Number(resumeItem.progress?.maxPositionSec || 0),
      } : null,
      nextClip: nextItem ? {
        mediaCourseItemId: nextItem.id,
        mediaItemId: nextItem.mediaItem.id,
        title: nextItem.mediaItem.title,
      } : null,
    });
  } catch (e) {
    return jsonError(e);
  }
}
