import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom, json } from "@/lib/media/http";
import { mediaError, validateSegments } from "@/lib/media/validators";
import { TRANSCRIPT_SELECT } from "@/lib/media/projections";
import { writeAdminAudit } from "@/lib/server/admin-audit";
async function find(id) {
  const row = await prisma.transcript.findUnique({
    where: { id },
    select: { ...TRANSCRIPT_SELECT, mediaItem: { select: { id: true, title: true, createdById: true } } },
  });
  if (!row) throw mediaError("NOT_FOUND", "Transcript not found", 404);
  return row;
}
export async function GET(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const row = await find(idFrom((await params).id));
    if (!canManageOwned(session, row.mediaItem)) {
      throw mediaError("FORBIDDEN", "You may only manage your own transcript", 403);
    }
    return NextResponse.json({ ...row, mediaItem: { id: row.mediaItem.id, title: row.mediaItem.title } });
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function PUT(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const row = await find(idFrom((await params).id));
    if (!canManageOwned(session, row.mediaItem))
      throw mediaError(
        "FORBIDDEN",
        "You may only manage your own transcript",
        403,
      );
    const body = await json(request);
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.transcript.update({
        where: { id: row.id },
        data: {
          segments: validateSegments(body.segments),
          editedById: session.uid,
          status: "DONE",
          lastError: null,
        },
        select: TRANSCRIPT_SELECT,
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "TRANSCRIPT", entityId: row.id }, tx);
      return saved;
    });
    return NextResponse.json(updated);
  } catch (e) {
    return adminMediaError(e);
  }
}
