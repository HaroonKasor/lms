import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { processTranscriptQueue } from "@/lib/media/transcript-queue";
function secret() {
  return String(process.env.CRON_SECRET || "").trim();
}
function allowed(request) {
  const expected = secret();
  const auth = String(request.headers.get("authorization") || "").trim();
  const supplied = String(request.headers.get("x-cron-secret") || "").trim()
    || (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "");
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  if (expectedBytes.length !== suppliedBytes.length) return false;
  return (
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}
export async function POST(request) {
  if (!secret())
    return NextResponse.json(
      {
        error: {
          code: "CRON_NOT_CONFIGURED",
          message: "Cron secret is not configured",
        },
      },
      { status: 503 },
    );
  if (!allowed(request))
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Unauthorized" } },
      { status: 401 },
    );
  try {
    return NextResponse.json({
      success: true,
      ...(await processTranscriptQueue({
        limit: Number(new URL(request.url).searchParams.get("limit")) || 10,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Transcript cron failed" } },
      { status: 500 },
    );
  }
}
