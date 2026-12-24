import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { idFrom, json } from "@/lib/media/http";
import { writeAdminAudit } from "@/lib/server/admin-audit";
import { mediaError } from "@/lib/media/validators";
export async function POST(request) {
  try {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const { ids } = await json(request);
    if (!Array.isArray(ids)) throw mediaError("INVALID_ORDER", "ลำดับหมวดหมู่ไม่ถูกต้อง");
    const categoryIds = ids.map((id) => idFrom(id));
    if (new Set(categoryIds).size !== categoryIds.length) throw mediaError("INVALID_ORDER", "รหัสหมวดหมู่ซ้ำกัน");
    await prisma.$transaction(async (tx) => {
      for (const [sortOrder, id] of categoryIds.entries()) {
        await tx.mediaCategory.update({ where: { id }, data: { sortOrder } });
      }
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "UPDATE", entity: "MEDIA_CATEGORY", message: "Reordered media categories", details: { categoryIds } }, tx);
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e);
  }
}
