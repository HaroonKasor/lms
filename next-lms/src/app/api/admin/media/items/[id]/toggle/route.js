import { adminMediaError } from '../../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom, json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
export async function POST(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const id = idFrom((await params).id);
    const item = await prisma.mediaItem.findUnique({ where: { id } });
    if (!item) throw mediaError("NOT_FOUND", "Media item not found", 404);
    if (!canManageOwned(session, item))
      throw mediaError("FORBIDDEN", "You may only manage your own media", 403);
    const body = await json(request);
    return NextResponse.json(
      await prisma.mediaItem.update({
        where: { id },
        data: { active: Boolean(body.active) },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
