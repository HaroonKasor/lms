import { adminMediaError } from '../../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom, json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
import { writeAdminAudit } from "@/lib/server/admin-audit";
export async function PUT(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const mediaCourseId = idFrom((await params).id);
    const course = await prisma.mediaCourse.findUnique({
      where: { id: mediaCourseId },
    });
    if (!course) throw mediaError("NOT_FOUND", "Media course not found", 404);
    if (!canManageOwned(session, course))
      throw mediaError(
        "FORBIDDEN",
        "You may only manage your own media courses",
        403,
      );
    const body = await json(request);
    const ids = body.mediaItemIds;
    if (!Array.isArray(ids)) throw mediaError("INVALID_ITEMS", "mediaItemIds must be a unique array");
    const itemIds = ids.map((id) => idFrom(id, "media item id"));
    if (new Set(itemIds).size !== itemIds.length) throw mediaError("INVALID_ITEMS", "mediaItemIds must be a unique array");
    const items = await prisma.mediaItem.findMany({
      where: { id: { in: itemIds } },
      select: { id: true, createdById: true },
    });
    if (items.length !== itemIds.length)
      throw mediaError("INVALID_ITEMS", "One or more media items do not exist");
    // An instructor may keep what is already in the course but may only ADD
    // items they own; admins any (4d security finding).
    if (!session.isAdmin) {
      const existing = new Set(
        (await prisma.mediaCourseItem.findMany({ where: { mediaCourseId }, select: { mediaItemId: true } }))
          .map((row) => String(row.mediaItemId)),
      );
      const foreign = items.filter((item) => !existing.has(String(item.id)) && Number(item.createdById) !== Number(session.uid));
      if (foreign.length)
        throw mediaError("ITEM_FORBIDDEN", "คุณเพิ่มได้เฉพาะสื่อที่คุณสร้างเอง", 403, { mediaItemIds: foreign.map((item) => Number(item.id)) });
    }
    await prisma.$transaction(async (tx) => {
      await tx.mediaCourseItem.deleteMany({ where: { mediaCourseId } });
      if (itemIds.length) {
        await tx.mediaCourseItem.createMany({
          data: itemIds.map((mediaItemId, sortOrder) => ({ mediaCourseId, mediaItemId, sortOrder })),
        });
      }
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "MEDIA_COURSE", entityId: mediaCourseId, message: "Updated media course items" }, tx);
    });
    return NextResponse.json(
      await prisma.mediaCourseItem.findMany({
        where: { mediaCourseId },
        // Display fields only: no file paths, owners or sizes.
        select: {
          id: true, mediaCourseId: true, mediaItemId: true, sortOrder: true,
          mediaItem: { select: { id: true, title: true, description: true, type: true, youtubeId: true, durationSec: true, thumbnailPath: true, active: true, availableFrom: true, availableUntil: true } },
        },
        orderBy: { sortOrder: "asc" },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
