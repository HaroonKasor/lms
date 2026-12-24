import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { idFrom, json } from "@/lib/media/http";
import { mediaError, parseCategoryInput } from "@/lib/media/validators";
import { writeAdminAudit } from "@/lib/server/admin-audit";
export async function GET(request, { params }) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const row = await prisma.mediaCategory.findUnique({
      where: { id: idFrom((await params).id) },
    });
    if (!row) throw mediaError("NOT_FOUND", "Media category not found", 404);
    return NextResponse.json(row);
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function PUT(request, { params }) {
  try {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const body = await json(request);
    const input = parseCategoryInput(body);
    const id = idFrom((await params).id);
    const row = await prisma.$transaction(async (tx) => {
      const saved = await tx.mediaCategory.update({
        where: { id },
        data: input,
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "MEDIA_CATEGORY", entityId: id }, tx);
      return saved;
    });
    return NextResponse.json(row);
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function DELETE(request, { params }) {
  try {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const id = idFrom((await params).id);
    if (await prisma.mediaItem.count({ where: { categoryId: id } }))
      throw mediaError(
        "CATEGORY_NOT_EMPTY",
        "Media category still has items",
        409,
      );
    await prisma.$transaction(async (tx) => {
      await tx.mediaCategory.delete({ where: { id } });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "DELETE", entity: "MEDIA_CATEGORY", entityId: id }, tx);
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e);
  }
}
