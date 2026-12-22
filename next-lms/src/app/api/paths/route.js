import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { PUBLIC_VISIBILITY_SELECT, isPublicCourse } from "@/lib/server/public-catalogue";

/** Lists published learning paths, optionally filtering by category or level. */
export async function GET(request) {
  const organizationId = await ensureDefaultOrganization();
  const { searchParams } = new URL(request.url);
  const level = String(searchParams.get("level") || "").trim();
  const categoryId = Number(searchParams.get("categoryId"));
  const where = { organization_id: organizationId, status: "published" };
  if (["beginner", "intermediate", "advanced", "all"].includes(level))
    where.level = level;
  if (Number.isInteger(categoryId) && categoryId > 0) {
    where.learning_path_courses = { some: { courses: { categoryId } } };
  }
  const paths = await prisma.learning_paths.findMany({
    where,
    select: {
      id: true, code: true, title: true, description: true, level: true, audience: true,
      cover_path: true, has_certificate: true, outcome_line: true,
      learning_path_courses: {
        orderBy: { order_no: "asc" },
        select: {
          courses: { select: { id: true, courseCode: true, title: true, titleEn: true, level: true, ...PUBLIC_VISIBILITY_SELECT } },
        },
      },
    },
    orderBy: { id: "desc" },
  });
  return NextResponse.json(paths.map((path) => ({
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
      .map((item) => item.courses)
      .filter((course) => isPublicCourse(course))
      .map((course) => ({ id: Number(course.id), courseCode: course.courseCode, title: course.title, titleEn: course.titleEn, level: course.level })),
  })));
}
