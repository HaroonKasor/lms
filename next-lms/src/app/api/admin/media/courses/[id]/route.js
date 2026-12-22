import { adminMediaError } from '../../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { canManageOwned } from "@/lib/media/access";
import { idFrom, json } from "@/lib/media/http";
import { mediaError, parseCourseInput } from "@/lib/media/validators";
async function owned(session, id) {
  const row = await prisma.mediaCourse.findUnique({
    where: { id },
    include: {
      items: { include: { mediaItem: true }, orderBy: { sortOrder: "asc" } },
    },
  });
  if (!row) throw mediaError("NOT_FOUND", "Media course not found", 404);
  if (!canManageOwned(session, row))
    throw mediaError(
      "FORBIDDEN",
      "You may only manage your own media courses",
      403,
    );
  return row;
}
export async function GET(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const row = await owned(session, idFrom((await params).id));
    return NextResponse.json(row);
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function PUT(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const id = idFrom((await params).id);
    await owned(session, id);
    const body = await json(request);
    const input = parseCourseInput(body);
    return NextResponse.json(
      await prisma.mediaCourse.update({
        where: { id },
        data: {
          ...input,
          description:
            body.description == null ? null : String(body.description),
          categoryId: body.categoryId == null ? null : Number(body.categoryId),
          isPublic: Boolean(body.isPublic),
          learningStart: body.learningStart
            ? new Date(body.learningStart)
            : null,
          learningEnd: body.learningEnd ? new Date(body.learningEnd) : null,
        },
      }),
    );
  } catch (e) {
    return adminMediaError(e);
  }
}
export async function DELETE(request, { params }) {
  try {
    const { session, response } = await requireSession(request, {
      requireAdmin: true,
      allowInstructor: true,
    });
    if (response) return response;
    const id = idFrom((await params).id);
    const row = await owned(session, id);
    const boundCourse = await prisma.course.findFirst({ where: { mediaCourseId: row.id }, select: { id: true } });
    if (boundCourse) {
      throw mediaError('MEDIA_COURSE_BOUND', 'หลักสูตรสื่อนี้ถูกผูกกับหลักสูตรเรียนแล้ว', 409, { courseIds: [Number(boundCourse.id)] });
    }
    await prisma.mediaCourse.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (e) {
    return adminMediaError(e);
  }
}
