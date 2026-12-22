import { generateCertificateVerifyCode } from "@/lib/certificates/verification-code";

/** Returns true only after every required path course has a completed enrollment. */
export function isPathComplete(pathCourses, enrollments) {
  const required = (pathCourses || []).filter(
    (item) => item.is_required !== false,
  );
  if (required.length === 0) return false;
  const completedCourseIds = new Set(
    (enrollments || [])
      .filter((item) => String(item?.status).toLowerCase() === "completed")
      .map((item) => String(item.courseId)),
  );
  return required.every((item) =>
    completedCourseIds.has(String(item.course_id)),
  );
}

/** Issues a path certificate once after all required courses have completed. */
export async function issueCompletedPathCertificates({
  prisma,
  userId,
  organizationId,
  recipientName,
}) {
  const assignments = await prisma.user_learning_paths.findMany({
    where: {
      user_id: userId,
      learning_paths: {
        organization_id: organizationId,
        has_certificate: true,
      },
    },
    include: {
      learning_paths: { include: { learning_path_courses: true } },
    },
  });
  const enrollments = await prisma.enrollment.findMany({
    where: { userId, organization_id: organizationId },
    select: { id: true, courseId: true, status: true },
  });
  const issued = [];
  for (const assignment of assignments) {
    const path = assignment.learning_paths;
    if (!isPathComplete(path.learning_path_courses, enrollments)) continue;
    // Older path certificates were anchored to one of the learner's
    // enrolments; newer ones carry the holder in userId.
    const existing = await prisma.certificate.findFirst({
      where: {
        learningPathId: path.id,
        OR: [{ userId }, { enrollment: { userId } }],
      },
      select: { id: true },
    });
    if (existing) continue;
    // No enrolment anchor: enrollment_id is unique, so anchoring a path
    // certificate took the slot of that course's own certificate.
    const certificate = await prisma.certificate.create({
      data: {
        userId,
        learningPathId: path.id,
        verifyCode: generateCertificateVerifyCode(),
        recipientName,
        status: "issued",
      },
    });
    await prisma.user_learning_paths.update({
      where: {
        user_id_learning_path_id: {
          user_id: userId,
          learning_path_id: path.id,
        },
      },
      data: {
        status: "completed",
        progress_percent: 100,
        completed_at: new Date(),
      },
    });
    issued.push(certificate);
  }
  return issued;
}
