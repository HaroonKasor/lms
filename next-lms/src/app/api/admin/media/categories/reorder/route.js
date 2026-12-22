import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";
export async function POST(request) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const { ids } = await json(request);
    if (!Array.isArray(ids) || new Set(ids.map(String)).size !== ids.length)
      throw mediaError("INVALID_ORDER", "ids must be a unique array");
    await prisma.$transaction(
      ids.map((id, sortOrder) =>
        prisma.mediaCategory.update({
          where: { id: Number(id) },
          data: { sortOrder },
        }),
      ),
    );
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e);
  }
}
