import { adminMediaError } from '../../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom, json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
import { MEDIA_ITEM_SELECT } from "@/lib/media/projections";
import { writeAdminAudit } from "@/lib/server/admin-audit";
export async function POST(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const id = idFrom((await params).id);
    const item = await prisma.mediaItem.findUnique({ where: { id }, select: { id: true, createdById: true } });
    if (!item) throw mediaError("NOT_FOUND", "Media item not found", 404);
    if (!canManageOwned(session, item))
      throw mediaError("FORBIDDEN", "You may only manage your own media", 403);
    const body = await json(request);
    if (typeof body?.active !== "boolean") throw mediaError("INVALID_STATUS", "สถานะสื่อไม่ถูกต้อง");
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.mediaItem.update({
        where: { id },
        data: { active: body.active },
        select: MEDIA_ITEM_SELECT,
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: body.active ? "ENABLE" : "DISABLE", entity: "MEDIA_ITEM", entityId: id }, tx);
      return saved;
    });
    return NextResponse.json(updated);
  } catch (e) {
    return adminMediaError(e);
  }
}
