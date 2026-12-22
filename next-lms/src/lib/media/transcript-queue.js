import * as YoutubeTranscriptPkg from "youtube-transcript";
import prisma from "@/lib/prisma";
import { resolveMediaPath } from "./storage";
import { transcribeWithGemini } from "./gemini";
import { validateSegments } from "./validators";

export async function fetchYoutubeTranscript(youtubeId) {
  const fetchTranscript =
    YoutubeTranscriptPkg.fetchTranscript ||
    YoutubeTranscriptPkg.YoutubeTranscript?.fetchTranscript;
  if (typeof fetchTranscript !== "function")
    throw new Error("youtube-transcript is unavailable");
  const rows = await fetchTranscript(youtubeId);
  return validateSegments(
    (rows || [])
      .map((row) => ({
        start:
          Number(row.offset || row.start || 0) /
          (Number(row.offset) > 1000 ? 1000 : 1),
        end:
          (Number(row.offset || row.start || 0) + Number(row.duration || 0)) /
          (Number(row.offset) > 1000 ? 1000 : 1),
        text: row.text,
      }))
      .filter((row) => row.end > row.start),
  );
}

export async function processTranscriptQueue({
  limit = 10,
  db = prisma,
  adapters = {},
} = {}) {
  const take = Math.min(100, Math.max(1, Number(limit) || 10));
  const queued = await db.transcript.findMany({
    where: { status: "QUEUED", attempts: { lt: 3 } },
    include: { mediaItem: true },
    take,
    orderBy: { createdAt: "asc" },
  });
  let done = 0;
  let failed = 0;
  for (const transcript of queued) {
    const claimed = await db.transcript.updateMany({
      where: { id: transcript.id, status: "QUEUED", attempts: { lt: 3 } },
      data: {
        status: "PROCESSING",
        attempts: { increment: 1 },
        lastError: null,
      },
    });
    if (!claimed.count) continue;
    try {
      const segments =
        transcript.source === "YOUTUBE"
          ? await (adapters.fetchYoutubeTranscript || fetchYoutubeTranscript)(
              transcript.mediaItem.youtubeId,
            )
          : await (adapters.transcribeWithGemini || transcribeWithGemini)(
              resolveMediaPath(transcript.mediaItem.filePath),
            );
      await db.transcript.update({
        where: { id: transcript.id },
        data: {
          status: "DONE",
          segments: validateSegments(segments),
          lastError: null,
        },
      });
      done += 1;
    } catch (error) {
      await db.transcript.update({
        where: { id: transcript.id },
        data: {
          status: "FAILED",
          lastError: String(
            error?.message || "Transcript processing failed",
          ).slice(0, 2000),
        },
      });
      failed += 1;
    }
  }
  return { picked: queued.length, done, failed };
}
