import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/request-validation";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { enrollInRound } from "@/lib/design-gaps/enrollment-service";
import { enrollInAuthoringRound } from "@/lib/course-authoring/service";
import { isPublicCourse, PUBLIC_VISIBILITY_SELECT } from "@/lib/server/public-catalogue";

function publicRoundForCourse(course) {
  return (course?.cohorts || []).find((round) => {
    if (round?.status !== "open") return false;
    if (!course.authoringType) return true;
    return (round.authoringStatus ?? course.authoringStatus) === "active"
      && (round.authoringVisibility ?? course.authoringVisibility) === "public";
  }) || null;
}

function startResponse(code, status = 409) {
  return NextResponse.json(
    { error: { code, message: "This course is not available for enrollment." } },
    { status },
  );
}

function presentEnrollment(enrollment, pending = false) {
  return {
    id: Number(enrollment.id),
    courseId: Number(enrollment.courseId),
    status: enrollment.status,
    pending: Boolean(pending),
  };
}

/** Starts a path and enrolls the learner in its first or all courses. */
export async function POST(request, { params }) {
  const { session, response } = await requireSession(request);
  if (response) return response;
  const { data: body, response: invalid } = await readJsonBody(request);
  if (invalid) return invalid;
  // Non-numeric ids are 404s, never a Prisma 500 (QA round 2 F16).
  const rawId = String((await params)?.id || "");
  if (!/^\d{1,15}$/.test(rawId)) return NextResponse.json({ error: "Path not found" }, { status: 404 });
  const organizationId = await ensureDefaultOrganization();
  const id = Number(rawId);
  const path = await prisma.learning_paths.findFirst({
    where: { id, organization_id: organizationId, status: "published" },
    include: {
      learning_path_courses: {
        include: {
          courses: {
            select: {
              id: true,
              authoringType: true,
              ...PUBLIC_VISIBILITY_SELECT,
            },
          },
        },
        orderBy: { order_no: "asc" },
      },
    },
  });
  if (!path)
    return NextResponse.json({ error: "Path not found" }, { status: 404 });
  const pathCourses = body?.allCourses
    ? path.learning_path_courses
    : path.learning_path_courses.slice(0, 1);
  if (pathCourses.length === 0 || pathCourses.some((item) => !isPublicCourse(item.courses))) {
    return startResponse("COURSE_NOT_PUBLIC");
  }

  const enrollments = [];
  for (const item of pathCourses) {
    const course = item.courses;
    const round = publicRoundForCourse(course);
    if (!round) return startResponse("REGISTRATION_CLOSED");
    const enroll = course.authoringType ? enrollInAuthoringRound : enrollInRound;
    try {
      const result = await enroll({
        prisma,
        organizationId,
        userId: session.uid,
        courseId: Number(course.id),
        cohortId: Number(round.id),
      });
      if (result.error) return startResponse(result.error);
      enrollments.push(presentEnrollment(result.enrollment, result.pending));
    } catch (error) {
      if (error?.code) return startResponse(error.code);
      throw error;
    }
  }

  const learningPath = await prisma.user_learning_paths.upsert({
    where: {
      user_id_learning_path_id: { user_id: session.uid, learning_path_id: path.id },
    },
    update: { status: "in_progress" },
    create: { user_id: session.uid, learning_path_id: path.id, status: "in_progress" },
  });
  return NextResponse.json({
    success: true,
    learningPath: { id: Number(learningPath.id), status: learningPath.status },
    enrollments,
  });
}
