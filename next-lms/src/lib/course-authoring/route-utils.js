import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { ensureDefaultOrganization, listUserRoleCodes } from '@/lib/server/enterprise-context';
import { readJsonBody } from '@/lib/server/request-validation';
import { authoringError, richTextToPlainText, sanitizeRichText } from './rules';
import { authoringErrorBody, canManageCourse } from './service';

/** Reads an authenticated authoring request and its JSON payload. */
export async function authoringRequest(request, { body = false } = {}) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return { response: auth.response };
    const organizationId = await ensureDefaultOrganization();
    if (!body) return { session: auth.session, organizationId };
    // Course descriptions are rich text up to 100,000 characters (F10 cap).
    const parsed = await readJsonBody(request, { maxBytes: 1024 * 1024 });
    if (parsed.response) return { response: parsed.response };
    return { session: auth.session, organizationId, body: parsed.data };
}

/** Finds a course in the active organization and applies instructor ownership. */
export async function managedCourse(id, organizationId, session, include = {}) {
    const course = await prisma.course.findFirst({
        where: { id: Number(id), organization_id: organizationId },
        include,
    });
    if (!course) throw authoringError('COURSE_NOT_FOUND', 'Course not found.');
    if (!canManageCourse(session, course)) throw authoringError('COURSE_FORBIDDEN', 'You may only manage courses you created.');
    return course;
}

/**
 * managedCourse for the legacy /api/courses and /api/courses/sections routes
 * (security review H2): null when the caller may manage the course, else the
 * coded 403 COURSE_FORBIDDEN / 404 COURSE_NOT_FOUND response.
 */
export async function managedCourseDenial(courseId, organizationId, session) {
    try {
        await managedCourse(courseId, organizationId, session);
        return null;
    } catch (error) {
        if (error?.code === 'COURSE_FORBIDDEN') return codedError(403, 'COURSE_FORBIDDEN', 'จัดการได้เฉพาะหลักสูตรที่คุณสร้าง');
        if (error?.code === 'COURSE_NOT_FOUND') return codedError(404, 'COURSE_NOT_FOUND', 'ไม่พบหลักสูตร');
        throw error;
    }
}

/** Validates basic fields that are required before either full or draft saving. */
export async function validateCourseBasics(payload, organizationId) {
    const courseCode = String(payload.courseCode || '').trim();
    const title = String(payload.title || payload.name || '').trim();
    const titleEn = String(payload.titleEn || payload.nameEn || '').trim();
    const categoryId = Number(payload.categoryId);
    if (!courseCode || courseCode.length > 100) {
        throw authoringError('INVALID_COURSE_CODE', 'Course code is required and at most 100 characters.', 'courseCode');
    }
    if (!title || title.length > 255) {
        throw authoringError('INVALID_TITLE', 'Thai course name is required and at most 255 characters.', 'title');
    }
    if (!titleEn || titleEn.length > 255) {
        throw authoringError('INVALID_TITLE_EN', 'English course name is required and at most 255 characters.', 'titleEn');
    }
    if (!Number.isInteger(categoryId) || categoryId <= 0) throw authoringError('CATEGORY_REQUIRED', 'Category is required.', 'categoryId');
    const category = await prisma.category.findFirst({ where: { id: categoryId, organization_id: organizationId } });
    if (!category) throw authoringError('CATEGORY_NOT_FOUND', 'Category not found.', 'categoryId');
    return { courseCode, title, titleEn, categoryId: category.id };
}

/** Verifies authoring instructors are active users with an instructor or admin role. */
export async function validateInstructorIds(value, organizationId, { required = true } = {}) {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) throw authoringError('INVALID_INSTRUCTORS', 'Instructor IDs must be a list.', 'instructorIds');
    const parsedIds = value.map(Number);
    if (parsedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
        throw authoringError('INVALID_INSTRUCTORS', 'Instructor IDs must be positive integers.', 'instructorIds');
    }
    const ids = Array.from(new Set(parsedIds));
    if (ids.length > 100) throw authoringError('TOO_MANY_INSTRUCTORS', 'At most 100 instructors are allowed.', 'instructorIds');
    if (required && ids.length === 0) throw authoringError('INSTRUCTOR_REQUIRED', 'At least one instructor is required.', 'instructorIds');
    for (const userId of ids) {
        const roles = await listUserRoleCodes(userId, organizationId);
        if (!roles.some((role) => ['ADMIN', 'INSTRUCTOR'].includes(String(role).toUpperCase()))) {
            throw authoringError('INVALID_INSTRUCTOR', 'Each instructor must have instructor or admin role.', 'instructorIds');
        }
    }
    return ids;
}

/** Confirms every submitted quiz/exam-set reference exists before saving it. */
/**
 * Exam sets must exist AND be quizzes of a course the caller manages in this
 * organization (admin: any course of the organization; QA round 3 N2). An
 * exam set the caller may not use reads as "not found".
 */
export async function validateExamSetReferences(configs = [], scope = {}, fields = configs.length === 2 ? ['preTest.examSetId', 'postTest.examSetId'] : ['examSetId']) {
    const ids = Array.from(new Set(configs.map((config) => Number(config?.examSetId))
        .filter((id) => Number.isInteger(id) && id > 0)));
    if (ids.length === 0) return;
    if (!scope?.session || !scope?.organizationId) throw new Error('validateExamSetReferences needs the caller scope');
    const found = await prisma.quiz.findMany({
        where: {
            id: { in: ids },
            course: { organization_id: scope.organizationId, ...(scope.session.isAdmin ? {} : { createdById: scope.session.uid }) },
        },
        select: { id: true },
    });
    const existing = new Set(found.map((quiz) => Number(quiz.id)));
    const missing = configs.findIndex((config) => config && Number.isInteger(Number(config.examSetId)) && !existing.has(Number(config.examSetId)));
    if (missing >= 0) {
        // Pre/post-test errors name their block (4b item 9).
        throw authoringError('INVALID_EXAM_SET', 'One or more exam sets do not exist.', fields[missing] || 'examSetId');
    }
}

/** Confirms that a MEDIA binding exists and respects instructor ownership. */
export async function validateCourseBinding(data, session) {
    if (data.authoringType !== 'MEDIA') return;
    const mediaCourse = await prisma.mediaCourse.findUnique({
        where: { id: Number(data.mediaCourseId) },
        select: { id: true, createdById: true },
    });
    if (!mediaCourse) {
        throw authoringError('MEDIA_COURSE_NOT_FOUND', 'Media course not found.', 'mediaCourseId');
    }
    if (!session?.isAdmin && Number(mediaCourse.createdById) !== Number(session?.uid)) {
        throw authoringError('MEDIA_COURSE_FORBIDDEN', 'You may only bind your own media course.', 'mediaCourseId');
    }
}

/** Replaces an authored course's instructors and prerequisite join rows. */
export async function replaceCourseRelations(tx, course, payload, organizationId, { draft = false } = {}) {
    if (!draft && payload.instructorIds === undefined && !(course?.course_instructors || []).length) {
        throw authoringError('INSTRUCTOR_REQUIRED', 'At least one instructor is required.', 'instructorIds');
    }
    const instructorIds = await validateInstructorIds(payload.instructorIds, organizationId, { required: !draft });
    if (instructorIds !== undefined) {
        await tx.courseInstructor.deleteMany({ where: { courseId: course.id } });
        if (instructorIds.length > 0) {
            await tx.courseInstructor.createMany({
                data: instructorIds.map((userId, index) => ({
                    courseId: course.id,
                    userId,
                    organization_id: organizationId,
                    isPrimary: index === 0,
                })),
            });
        }
    }
    if (payload.prerequisiteCourseIds !== undefined) {
        if (!Array.isArray(payload.prerequisiteCourseIds)) {
            throw authoringError('INVALID_PREREQUISITE', 'Prerequisite IDs must be a list.', 'prerequisiteCourseIds');
        }
        const parsedIds = payload.prerequisiteCourseIds.map(Number);
        if (parsedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
            throw authoringError('INVALID_PREREQUISITE', 'Prerequisite IDs must be positive integers.', 'prerequisiteCourseIds');
        }
        const ids = Array.from(new Set(parsedIds));
        if (ids.length > 200) {
            throw authoringError('TOO_MANY_PREREQUISITES', 'At most 200 prerequisites are allowed.', 'prerequisiteCourseIds');
        }
        if (ids.includes(Number(course.id))) {
            throw authoringError('SELF_PREREQUISITE', 'A course cannot require itself.', 'prerequisiteCourseIds');
        }
        const count = await tx.course.count({ where: { id: { in: ids }, organization_id: organizationId } });
        if (count !== ids.length) {
            throw authoringError('INVALID_PREREQUISITE', 'One or more prerequisites do not exist.', 'prerequisiteCourseIds');
        }
        await tx.coursePrerequisite.deleteMany({ where: { courseId: course.id } });
        if (ids.length > 0) {
            await tx.coursePrerequisite.createMany({
                data: ids.map((prerequisiteCourseId) => ({
                    courseId: course.id,
                    prerequisiteCourseId,
                    organization_id: organizationId,
                })),
            });
        }
    }
}

/** Statuses that hold a round seat (same as the enrolment capacity check). */
export const SEAT_STATUSES = ['enrolled', 'in_progress', 'pending'];

/** Adds seatsTaken (active statuses only) to each round (4c item 6). */
export async function withSeatsTaken(rounds) {
    const list = Array.isArray(rounds) ? rounds : [rounds];
    const ids = list.filter(Boolean).map((round) => round.id);
    const counts = ids.length
        ? await prisma.enrollment.groupBy({ by: ['cohort_id'], where: { cohort_id: { in: ids }, status: { in: SEAT_STATUSES } }, _count: { _all: true } })
        : [];
    const byRound = new Map(counts.map((row) => [String(row.cohort_id), row._count._all]));
    const mapped = list.map((round) => (round ? { ...round, seatsTaken: byRound.get(String(round.id)) || 0 } : round));
    return Array.isArray(rounds) ? mapped : mapped[0];
}

/** Returns a consistent authoring error response. */
export function respondAuthoringError(error) {
    const statusByCode = {
        COURSE_NOT_FOUND: 404,
        ROUND_NOT_FOUND: 404,
        CATEGORY_NOT_FOUND: 404,
        COURSE_FORBIDDEN: 403,
        ROUND_FORBIDDEN: 403,
        ALREADY_ENROLLED: 409,
        ROUND_FULL: 409,
        REGISTRATION_CLOSED: 409,
        ENROLLMENT_REJECTED: 409,
        ENROLLMENT_BUSY: 409,
        COURSE_CODE_EXISTS: 409,
        COURSE_NOT_DRAFT: 409,
        ENROLLMENT_NOT_FOUND: 404,
        EXAM_SET_NOT_FOUND: 404,
        PAYLOAD_TOO_LARGE: 413,
        COURSE_HAS_ENROLMENTS: 409,
        ROUND_HAS_ENROLMENTS: 409,
        COURSE_HAS_RESPONSES: 409,
    };
    const status = statusByCode[error?.code] || (error?.code ? 400 : 500);
    return NextResponse.json(authoringErrorBody(error), { status });
}

/** Maps authoring fields to a stable JSON shape. */
export function mapAuthoringCourse(course) {
    const descriptionHtml = sanitizeRichText(course?.description || '');
    return {
        ...course,
        // `description` remains the legacy rich-text field for the authoring
        // editor. New consumers must choose the explicit representation.
        description: descriptionHtml,
        descriptionHtml,
        descriptionPlainText: richTextToPlainText(descriptionHtml),
        instructorIds: (course?.course_instructors || []).map((item) => Number(item.userId)),
        prerequisiteCourseIds: (course?.course_prerequisites_course_prerequisites_course_id_organization_idTocourses || [])
            .map((item) => Number(item.prerequisiteCourseId)),
    };
}
