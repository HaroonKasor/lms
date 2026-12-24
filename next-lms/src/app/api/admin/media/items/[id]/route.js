import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { dateOrNull, idFrom, json } from "@/lib/media/http";
import { deleteMediaItem } from "@/lib/media/service";
import { MEDIA_ITEM_SELECT, toMediaItem } from "@/lib/media/projections";
import { writeAdminAudit } from "@/lib/server/admin-audit";
import { mediaError, parseMediaInput } from "@/lib/media/validators";
async function editable(session, id) {
  const item = await prisma.mediaItem.findUnique({ where: { id }, select: { ...MEDIA_ITEM_SELECT, createdById: true } });
  if (!item) throw mediaError("NOT_FOUND", "Media item not found", 404);
  if (!canManageOwned(session, item))
    throw mediaError("FORBIDDEN", "You may only manage your own media", 403);
  return item;
}
export async function GET(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const item = await editable(session, idFrom((await params).id));
    return NextResponse.json(toMediaItem(item));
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
    const id = idFrom((await params).id);
    await editable(session, id);
    const body = await json(request);
    const input = parseMediaInput(body);
    const item = await prisma.$transaction(async (tx) => {
      const saved = await tx.mediaItem.update({
        where: { id },
        data: {
          ...input,
          ...(Object.hasOwn(body, 'categoryId') ? { categoryId: body.categoryId === null ? null : idFrom(body.categoryId) } : {}),
          active: body.active == null ? undefined : Boolean(body.active),
          durationSec:
            body.durationSec == null ? undefined : Number(body.durationSec),
          ...(Object.hasOwn(body, 'availableFrom') ? { availableFrom: dateOrNull(body.availableFrom) } : {}),
          ...(Object.hasOwn(body, 'availableUntil') ? { availableUntil: dateOrNull(body.availableUntil) } : {}),
        },
        select: MEDIA_ITEM_SELECT,
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "MEDIA_ITEM", entityId: id }, tx);
      return saved;
    });
    return NextResponse.json(item);
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function DELETE(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const id = idFrom((await params).id);
    await editable(session, id);
    await prisma.$transaction(async (tx) => {
      await deleteMediaItem(id, tx);
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "DELETE", entity: "MEDIA_ITEM", entityId: id }, tx);
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e);
  }
}
