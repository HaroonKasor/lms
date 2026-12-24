import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { TRANSCRIPT_SELECT } from "@/lib/media/projections";

export async function GET(request) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const p = new URL(request.url).searchParams;
    const mediaItem = {
      ...(session.isAdmin ? {} : { createdById: session.uid }),
      ...(p.get("q") ? { title: { contains: p.get("q") } } : {}),
    };
    const where = {
      ...(p.get("status") ? { status: p.get("status").toUpperCase() } : {}),
      ...(p.get("source") ? { source: p.get("source").toUpperCase() } : {}),
      ...(Object.keys(mediaItem).length ? { mediaItem } : {}),
    };
    return NextResponse.json(
      await prisma.transcript.findMany({
        where,
        select: {
          ...TRANSCRIPT_SELECT,
          mediaItem: { select: { id: true, title: true } },
        },
        orderBy: { updatedAt: "desc" },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
