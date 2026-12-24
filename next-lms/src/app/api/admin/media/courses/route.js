import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { dateOrNull, idFrom, json } from "@/lib/media/http";
import { parseCourseInput } from "@/lib/media/validators";
import { writeAdminAudit } from "@/lib/server/admin-audit";
export async function GET(request) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    return NextResponse.json(
      (await prisma.mediaCourse.findMany({
        where: session.isAdmin ? {} : { createdById: session.uid },
        select: {
          id: true, categoryId: true, title: true, description: true, coverPath: true,
          isPublic: true, learningStart: true, learningEnd: true, seekPolicy: true,
          completionMode: true, completionPercent: true, createdById: true, createdAt: true, updatedAt: true,
          category: { select: { id: true, name: true } },
          items: { select: { mediaItem: { select: { durationSec: true } } } },
          course: { select: { id: true, _count: { select: { enrollments: true } } } },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: "desc" },
      })).map((item) => ({
        ...item,
        id: Number(item.id), categoryId: item.categoryId == null ? null : Number(item.categoryId), createdById: Number(item.createdById),
        totalDurationSec: item.items.reduce((total, row) => total + Math.max(0, Number(row.mediaItem?.durationSec || 0)), 0),
        learnerCount: Number(item.course?._count?.enrollments || 0),
      })),
    );
  } catch (e) {
    return adminMediaError(e);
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
    const input = parseCourseInput(body);
    const row = await prisma.$transaction(async (tx) => {
      const saved = await tx.mediaCourse.create({
        data: {
          ...input,
          description:
            body.description == null ? null : String(body.description),
          coverPath: input.coverPath ?? null,
          isPublic: Boolean(body.isPublic),
          categoryId: body.categoryId == null ? null : idFrom(body.categoryId),
          learningStart: dateOrNull(body.learningStart),
          learningEnd: dateOrNull(body.learningEnd),
          createdById: session.uid,
        },
        select: {
          id: true, categoryId: true, title: true, description: true, coverPath: true,
          isPublic: true, learningStart: true, learningEnd: true, seekPolicy: true,
          completionMode: true, completionPercent: true, createdById: true, createdAt: true, updatedAt: true,
        },
      });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "CREATE", entity: "MEDIA_COURSE", entityId: saved.id }, tx);
      return saved;
    });
    return NextResponse.json(row, { status: 201 });
  } catch (e) {
    return adminMediaError(e);
  }
}
