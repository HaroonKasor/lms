import { adminMediaError } from '../../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
import { TRANSCRIPT_SELECT } from "@/lib/media/projections";
import { writeAdminAudit } from "@/lib/server/admin-audit";
export async function POST(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const row = await prisma.transcript.findUnique({
      where: { id: idFrom((await params).id) },
      select: { id: true, status: true, attempts: true, mediaItem: { select: { createdById: true } } },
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
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.transcript.update({
        where: { id: row.id },
        data: { status: "QUEUED", lastError: null },
        select: TRANSCRIPT_SELECT,
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "TRANSCRIPT", entityId: row.id, message: "Queued transcript retry" }, tx);
      return saved;
    });
    return NextResponse.json(updated);
  } catch (e) {
    return adminMediaError(e);
  }
}
