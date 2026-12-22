import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { json } from "@/lib/media/http";
import { createMediaItem } from "@/lib/media/service";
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
    const page = Math.max(1, Number(p.get("page")) || 1);
    const where = {
      ...(session.isAdmin ? {} : { createdById: session.uid }),
      ...(p.get("q") ? { title: { contains: p.get("q") } } : {}),
      ...(p.get("categoryId")
        ? { categoryId: Number(p.get("categoryId")) }
        : {}),
      ...(p.get("type") ? { type: String(p.get("type")).toUpperCase() } : {}),
      ...(p.has("active") ? { active: p.get("active") === "true" } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.mediaItem.findMany({
        where,
        select: {
          id: true, categoryId: true, title: true, description: true, type: true,
          youtubeId: true, filePath: true, mimeType: true, sizeBytes: true,
          durationSec: true, tags: true, active: true, availableFrom: true,
          availableUntil: true, createdById: true, createdAt: true, updatedAt: true,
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
    return NextResponse.json({ items: items.map((item) => ({ ...item, id: Number(item.id), categoryId: item.categoryId == null ? null : Number(item.categoryId), createdById: Number(item.createdById), usageCount: item._count.courseItems })), page, total, pageSize: 20 });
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
    const item = await createMediaItem({
      ...input,
      type: "YOUTUBE",
      youtubeId,
      categoryId: body.categoryId ? Number(body.categoryId) : null,
      createdById: session.uid,
      active: body.active !== false,
      availableFrom: body.availableFrom ? new Date(body.availableFrom) : null,
      availableUntil: body.availableUntil
        ? new Date(body.availableUntil)
        : null,
    });
    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    return adminMediaError(error, error?.code === "P2002" ? 409 : 500);
  }
}
