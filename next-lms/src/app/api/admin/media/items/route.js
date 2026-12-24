import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { dateOrNull, idFrom, json } from "@/lib/media/http";
import { createMediaItem } from "@/lib/media/service";
import { MEDIA_ITEM_SELECT, toMediaItem } from "@/lib/media/projections";
import { writeAdminAudit } from "@/lib/server/admin-audit";
import { parsePositiveInt } from "@/lib/server/api-errors";
import {
  mediaError,
  parseMediaInput,
  parseYouTubeId,
} from "@/lib/media/validators";

export async function GET(request) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const p = new URL(request.url).searchParams;
    const pageResult = parsePositiveInt(p.get("page"), { fallback: 1, max: 10000 });
    const categoryResult = parsePositiveInt(p.get("categoryId"), { field: "categoryId" });
    const type = p.get("type")?.toUpperCase();
    if (pageResult.error) throw mediaError("INVALID_PAGE", "เลขหน้าไม่ถูกต้อง");
    if (categoryResult.error) throw mediaError("INVALID_CATEGORY_ID", "รหัสหมวดหมู่สื่อไม่ถูกต้อง");
    if (type && !["MP4", "YOUTUBE"].includes(type)) throw mediaError("INVALID_TYPE", "ประเภทสื่อไม่ถูกต้อง");
    if (p.has("active") && !["true", "false"].includes(p.get("active"))) throw mediaError("INVALID_STATUS", "สถานะสื่อไม่ถูกต้อง");
    if ((p.get("q") || "").length > 120) throw mediaError("INVALID_QUERY", "คำค้นหายาวเกินไป");
    const page = pageResult.value;
    const where = {
      ...(session.isAdmin ? {} : { createdById: session.uid }),
      ...(p.get("q") ? { title: { contains: p.get("q") } } : {}),
      ...(categoryResult.value ? { categoryId: categoryResult.value } : {}),
      ...(type ? { type } : {}),
      ...(p.has("active") ? { active: p.get("active") === "true" } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.mediaItem.findMany({
        where,
        select: {
          ...MEDIA_ITEM_SELECT,
          category: { select: { id: true, name: true } },
          transcript: { select: { id: true, status: true, updatedAt: true } },
          _count: { select: { courseItems: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * 20,
        take: 20,
      }),
      prisma.mediaItem.count({ where }),
    ]);
    return NextResponse.json({ items: items.map((item) => ({ ...item, id: Number(item.id), categoryId: item.categoryId == null ? null : Number(item.categoryId), usageCount: item._count.courseItems })), page, total, pageSize: 20 });
  } catch (error) {
    return adminMediaError(error);
  }
}
export async function POST(request) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const body = await json(request);
    const input = parseMediaInput(body);
    const youtubeId = parseYouTubeId(
      body.youtubeId || body.youtubeUrl || body.url,
    );
    if (!youtubeId)
      throw mediaError(
        "INVALID_YOUTUBE_ID",
        "A valid YouTube URL or video id is required",
      );
    const data = {
      ...input,
      type: "YOUTUBE",
      youtubeId,
      categoryId: body.categoryId == null ? null : idFrom(body.categoryId),
      createdById: session.uid,
      active: body.active !== false,
      availableFrom: dateOrNull(body.availableFrom),
      availableUntil: dateOrNull(body.availableUntil),
    };
    const item = await prisma.$transaction(async (tx) => {
      const created = await createMediaItem(data, tx);
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: 'CREATE', entity: 'MEDIA_ITEM', entityId: created.id, message: 'Created YouTube media item', request: { path: '/api/admin/media/items', method: 'POST' } }, tx);
      return created;
    });
    return NextResponse.json(toMediaItem(item), { status: 201 });
  } catch (error) {
    return adminMediaError(error);
  }
}
