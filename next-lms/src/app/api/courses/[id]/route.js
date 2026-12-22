import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import {
  publicInstructor,
  resolveEstimatedMinutes,
} from "@/lib/design-gaps/course";
import { effectiveRoundValue } from "@/lib/course-authoring/rules";
import { PUBLIC_VISIBILITY_SELECT, isPublicCourse } from "@/lib/server/public-catalogue";
import { PUBLIC_INSTRUCTOR_SELECT } from "@/lib/server/public-user";
import { coverUrlFor } from '@/lib/course-authoring/cover-url';
import { richTextToPlainText, sanitizeRichText } from '@/lib/course-authoring/rules';

/** Returns a public course detail record for the redesigned course page. */
export async function GET(_request, { params }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid course id" }, { status: 400 });
  }

  const organizationId = await ensureDefaultOrganization();
  // Explicit select: public detail fields only. Instructor user rows use
  // PUBLIC_INSTRUCTOR_SELECT, so the password hash and email are never loaded.
  const course = await prisma.course.findFirst({
    where: { id, organization_id: organizationId, deletedAt: null },
    select: {
      id: true,
      courseCode: true,
      title: true,
      titleEn: true,
      description: true,
      outcomeLine: true,
      learningOutcomes: true,
      language: true,
      estimatedMinutes: true,
      level: true,
      hasCertificate: true,
      ...PUBLIC_VISIBILITY_SELECT,
      coverImagePath: true,
      mediaCourseId: true,
      authoringType: true,
      requiresApproval: true,
      authoringApproval: true,
      categories: {
        select: { id: true, name: true, slug: true, isActive: true },
      },
      course_prerequisites_course_prerequisites_course_id_organization_idTocourses: {
        select: {
          courses_course_prerequisites_prerequisite_course_id_organization_idTocourses: {
            select: {
              id: true,
              title: true,
              deletedAt: true,
              ...PUBLIC_VISIBILITY_SELECT,
              categories: { select: { isActive: true } },
            },
          },
        },
      },
      cohorts: {
        select: {
          id: true, name: true, status: true, authoringStatus: true, authoringVisibility: true,
          authoringApproval: true,
          start_at: true, end_at: true, registration_start: true, registration_end: true,
          max_learners: true, detail: true,
          _count: {
            select: {
              enrollments: {
                where: { status: { in: ["enrolled", "in_progress", "pending"] } },
              },
            },
          },
        },
      },
      sections: {
        orderBy: [{ orderNo: "asc" }, { id: "asc" }],
        select: {
          id: true, title: true, orderNo: true, sectionType: true, isPreview: true,
          asset: { select: { metadataJson: true } },
        },
      },
      mediaCourse: {
        select: {
          items: {
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              sortOrder: true,
              mediaItem: { select: { id: true, title: true, durationSec: true } },
            },
          },
        },
      },
      course_instructors: {
        select: { organization_users: { select: { users: { select: PUBLIC_INSTRUCTOR_SELECT } } } },
      },
      learning_path_courses: {
        select: { learning_paths: { select: { id: true, code: true, title: true, level: true, status: true } } },
      },
    },
  });
  if (!isPublicCourse(course))
    return NextResponse.json({ error: "Course not found" }, { status: 404 });

  const [reviews, learnerCount] = await Promise.all([
    prisma.course_reviews.aggregate({
      where: { course_id: course.id, is_public: true },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.enrollment.count({
      where: {
        courseId: course.id,
        organization_id: organizationId,
        status: { in: ["enrolled", "in_progress", "completed", "pending"] },
      },
    }),
  ]);
  const curriculum = course.sections.map((section) => ({
    id: Number(section.id),
    title: section.title,
    orderNo: section.orderNo,
    sectionType: section.sectionType,
    durationMinutes: durationMinutesFromAsset(section.asset?.metadataJson),
    isPreview: section.isPreview,
    chapters: [],
  }));
  const mediaLessons = (course.mediaCourse?.items || [])
    .map((item) => item.mediaItem)
    .filter(Boolean)
    .map((item) => ({
      id: Number(item.id),
      title: item.title,
      durationMinutes: Math.max(0, Math.round(Number(item.durationSec || 0) / 60)),
    }));
  const publicCurriculum = mediaLessons.length > 0
    ? [{
        id: null,
        title: course.title,
        orderNo: 1,
        sectionType: "media",
        durationMinutes: mediaLessons.reduce((total, item) => total + item.durationMinutes, 0),
        isPreview: false,
        chapters: mediaLessons,
      }]
    : curriculum;
  const prerequisites = (
    course.course_prerequisites_course_prerequisites_course_id_organization_idTocourses || []
  )
    .map((item) => item.courses_course_prerequisites_prerequisite_course_id_organization_idTocourses)
    .filter((prerequisite) => prerequisite && isPublicCourse(prerequisite))
    .map((prerequisite) => ({ id: Number(prerequisite.id), title: prerequisite.title }));

  const descriptionHtml = sanitizeRichText(course.description || '');
  const learningOutcomes = (Array.isArray(course.learningOutcomes) ? course.learningOutcomes : [])
    .map((outcome) => richTextToPlainText(outcome))
    .filter(Boolean);

  return NextResponse.json({
    id: Number(course.id),
    courseCode: course.courseCode,
    title: course.title,
    titleEn: course.titleEn,
    coverUrl: coverUrlFor(course.coverImagePath),
    mediaCourseId: course.mediaCourseId == null ? null : Number(course.mediaCourseId),
    description: descriptionHtml,
    descriptionHtml,
    descriptionPlainText: richTextToPlainText(descriptionHtml),
    outcomeLine: course.outcomeLine,
    learningOutcomes,
    language: course.language,
    estimatedMinutes: resolveEstimatedMinutes(
      course.estimatedMinutes,
      publicCurriculum,
    ),
    level: course.level,
    hasCertificate: course.hasCertificate,
    category: course.categories ? {
      id: Number(course.categories.id),
      name: course.categories.name,
      slug: course.categories.slug,
    } : null,
    ratingAvg: Number(reviews._avg.rating || 0),
    ratingCount: reviews._count._all,
    learnerCount,
    curriculum: publicCurriculum,
    prerequisites,
    instructors: course.course_instructors
      .map((item) => item.organization_users?.users)
      .filter((user) => user && !user.deletedAt)
      .map(publicInstructor),
    paths: course.learning_path_courses
      .map((item) => item.learning_paths)
      .filter((path) => path?.status === 'published')
      .map((path) => ({ id: Number(path.id), code: path.code, title: path.title, level: path.level })),
    rounds: course.cohorts
      .filter((round) => course.authoringType
        ? effectiveRoundValue(round, course, "authoringStatus") === "active"
          && effectiveRoundValue(round, course, "authoringVisibility") === "public"
        : round.status === "open")
      .map((round) => ({
        id: Number(round.id),
        name: round.name,
        startAt: round.start_at,
        endAt: round.end_at,
        registrationStart: round.registration_start,
        registrationEnd: round.registration_end,
        maxLearners: round.max_learners,
        detail: round.detail,
        approvalMode: roundApprovalMode(round, course),
        seatsTotal: round.max_learners == null ? null : Number(round.max_learners),
        seatsTaken: Number(round._count?.enrollments || 0),
        enrollStart: round.registration_start,
        enrollEnd: round.registration_end,
        learnStart: round.start_at,
        learnEnd: round.end_at,
      })),
  });
}

function durationMinutesFromAsset(metadata) {
  if (!metadata || typeof metadata !== "object") return 0;
  const minutes = Number(metadata.durationMinutes);
  if (Number.isFinite(minutes) && minutes >= 0) return Math.round(minutes);
  const seconds = Number(metadata.durationSec);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds / 60) : 0;
}

function roundApprovalMode(round, course) {
  const configured = course.authoringType
    ? effectiveRoundValue(round, course, "authoringApproval")
    : (course.requiresApproval ? "manual" : "auto");
  return configured === "admin" ? "manual" : (configured || "auto");
}
