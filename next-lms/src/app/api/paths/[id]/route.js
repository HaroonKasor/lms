import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { PUBLIC_VISIBILITY_SELECT, isPublicCourse } from "@/lib/server/public-catalogue";

/** Returns a published learning path and its ordered courses. */
export async function GET(_request, { params }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0)
    return NextResponse.json({ error: "Path not found" }, { status: 404 });
  const organizationId = await ensureDefaultOrganization();
  const path = await prisma.learning_paths.findFirst({
    where: { id, organization_id: organizationId, status: "published" },
    select: {
      id: true, code: true, title: true, description: true, level: true, audience: true,
      cover_path: true, has_certificate: true, outcome_line: true,
      learning_path_courses: {
        orderBy: { order_no: "asc" },
        select: {
          is_required: true,
          courses: { select: { id: true, courseCode: true, title: true, titleEn: true, level: true, ...PUBLIC_VISIBILITY_SELECT } },
        },
      },
    },
  });
  if (!path)
    return NextResponse.json({ error: "Path not found" }, { status: 404 });
  return NextResponse.json({
    id: Number(path.id),
    code: path.code,
    title: path.title,
    description: path.description,
    level: path.level,
    audience: path.audience,
    coverPath: path.cover_path,
    hasCertificate: path.has_certificate,
    outcomeLine: path.outcome_line,
    courses: path.learning_path_courses
      .map((item) => item.courses && { ...item.courses, isRequired: item.is_required })
      .filter((course) => isPublicCourse(course))
      .map((course) => ({ id: Number(course.id), courseCode: course.courseCode, title: course.title, titleEn: course.titleEn, level: course.level, isRequired: course.isRequired })),
  });
}
