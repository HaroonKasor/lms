import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { idFrom, json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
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
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const body = await json(request);
    const name = String(body.name || "").trim();
    if (!name || name.length > 60)
      throw mediaError("INVALID_NAME", "Name must be 1–60 characters");
    return NextResponse.json(
      await prisma.mediaCategory.update({
        where: { id: idFrom((await params).id) },
        data: { name, sortOrder: Number(body.sortOrder) || 0 },
      }),
    );
  } catch (e) {
    return adminMediaError(e, e?.code === "P2025" ? 404 : 500);
  }
}
export async function DELETE(request, { params }) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const id = idFrom((await params).id);
    if (await prisma.mediaItem.count({ where: { categoryId: id } }))
      throw mediaError(
        "CATEGORY_NOT_EMPTY",
        "Media category still has items",
        409,
      );
    await prisma.mediaCategory.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e, e?.code === "P2025" ? 404 : 500);
  }
}
