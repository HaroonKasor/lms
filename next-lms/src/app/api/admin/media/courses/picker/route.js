import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";

export async function GET(request) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    return NextResponse.json(
      await prisma.mediaItem.findMany({
        where: { active: true, ...(session.isAdmin ? {} : { createdById: session.uid }) },
        select: {
          id: true,
          title: true,
          type: true,
          durationSec: true,
          categoryId: true,
        },
        orderBy: { title: "asc" },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
