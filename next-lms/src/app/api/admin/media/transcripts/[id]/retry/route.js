import { adminMediaError } from '../../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
export async function POST(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const row = await prisma.transcript.findUnique({
      where: { id: idFrom((await params).id) },
      include: { mediaItem: true },
    });
    if (!row) throw mediaError("NOT_FOUND", "Transcript not found", 404);
    if (!canManageOwned(session, row.mediaItem))
      throw mediaError(
        "FORBIDDEN",
        "You may only manage your own transcript",
        403,
      );
    if (row.status !== "FAILED" || row.attempts >= 3)
      throw mediaError(
        "RETRY_NOT_ALLOWED",
        "Only failed transcripts with fewer than 3 attempts can be retried",
      );
    return NextResponse.json(
      await prisma.transcript.update({
        where: { id: row.id },
        data: { status: "QUEUED", lastError: null },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
