import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { publicInstructor } from "@/lib/design-gaps/course";
import { PUBLIC_VISIBILITY_SELECT, isPublicCourse } from "@/lib/server/public-catalogue";
import { PUBLIC_INSTRUCTOR_SELECT } from "@/lib/server/public-user";

/** Returns public-only instructor data and published course statistics. */
export async function GET(_request, { params }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0)
    return NextResponse.json(
      { error: "Invalid instructor id" },
      { status: 400 },
    );

  const organizationId = await ensureDefaultOrganization();
  // Explicit select: the password hash, email, phone and login data are never loaded.
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      ...PUBLIC_INSTRUCTOR_SELECT,
      organization_users: {
        where: { organization_id: organizationId },
        select: {
          course_instructors: {
            select: {
              courses: {
                select: {
                  id: true, courseCode: true, title: true, titleEn: true, description: true,
                  level: true, estimatedMinutes: true, ...PUBLIC_VISIBILITY_SELECT,
                },
              },
            },
          },
        },
      },
    },
  });
  const courses = (user?.deletedAt ? [] : user?.organization_users || [])
    .flatMap((membership) =>
      membership.course_instructors.map((item) => item.courses),
    )
    .filter((course) => isPublicCourse(course));
  // Only someone teaching a public course has a public profile; any other
  // user id (learners, admins, deleted accounts) is indistinguishable from missing.
  if (!user || courses.length === 0)
    return NextResponse.json(
      { error: "Instructor not found" },
      { status: 404 },
    );
  const learnerCount = await prisma.enrollment.count({
    where: {
      courseId: { in: courses.map((course) => course.id) },
      organization_id: organizationId,
      status: { in: ["enrolled", "in_progress", "completed", "pending"] },
    },
  });
  return NextResponse.json({
    ...publicInstructor(user),
    courses: courses.map((course) => ({
      id: Number(course.id),
      courseCode: course.courseCode,
      title: course.title,
      titleEn: course.titleEn,
      description: course.description,
      level: course.level,
      estimatedMinutes: course.estimatedMinutes,
    })),
    courseCount: courses.length,
    learnerCount,
  });
}
