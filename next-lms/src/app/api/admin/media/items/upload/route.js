import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";

import { createMediaItem } from "@/lib/media/service";
import { toMediaItem } from "@/lib/media/projections";
import { removeStoredMediaFile, writeMp4Upload } from "@/lib/media/storage";
import { mediaError } from "@/lib/media/validators";
import { decodeUploadTitle } from '@/lib/media/upload-metadata';
import { writeAdminAudit } from '@/lib/server/admin-audit';
export async function POST(request) {
  let saved = null;
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const title = decodeUploadTitle(request.headers);
    if (!title || title.length > 120)
      throw mediaError(
        "INVALID_TITLE",
        "ชื่อสื่อต้องมี 1–120 ตัวอักษร",
      );
    const categoryHeader = request.headers.get("x-media-category-id");
    let categoryId = null;
    if (categoryHeader !== null && categoryHeader !== "") {
      if (!/^[1-9]\d{0,14}$/.test(categoryHeader)) {
        throw mediaError("INVALID_CATEGORY_ID", "รหัสหมวดหมู่สื่อไม่ถูกต้อง", 400);
      }
      categoryId = Number(categoryHeader);
      // Media categories are organisation-wide in this schema. Existence is
      // checked before consuming the upload stream or touching storage.
      const category = await prisma.mediaCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
      if (!category) throw mediaError("CATEGORY_NOT_FOUND", "ไม่พบหมวดหมู่สื่อ", 404);
    }
    saved = await writeMp4Upload({
      body: request.body,
      contentLength: request.headers.get("content-length"),
      contentType: request.headers.get("content-type"),
    });
    const item = await prisma.$transaction(async (tx) => {
      const created = await createMediaItem({
        ...saved,
        title,
        type: "MP4",
        categoryId,
        createdById: session.uid,
        tags: [],
        active: true,
      }, tx);
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: 'CREATE', entity: 'MEDIA_ITEM', entityId: created.id, message: 'Uploaded MP4 media item', request: { path: '/api/admin/media/items/upload', method: 'POST' } }, tx);
      return created;
    });
    saved = null;
    return NextResponse.json(toMediaItem(item), { status: 201 });
  } catch (e) {
    // A failed media/transcript transaction leaves no row referencing the file.
    if (saved?.filePath) await removeStoredMediaFile(saved.filePath);
    return adminMediaError(e);
  }
}
