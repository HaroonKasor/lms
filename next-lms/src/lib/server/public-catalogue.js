import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { isCatalogueVisible } from '@/lib/course-authoring/rules';
import { PUBLIC_USER_SELECT, publicUserName } from '@/lib/server/public-user';
import { coverUrlFor } from '@/lib/course-authoring/cover-url';

const COUNTED_ENROLLMENT_STATUSES = ['enrolled', 'in_progress', 'completed', 'pending'];

/** Columns needed to decide whether a course is publicly visible. */
export const PUBLIC_VISIBILITY_SELECT = {
    deletedAt: true,
    publishStatus: true,
    visibility: true,
    authoringType: true,
    authoringStatus: true,
    authoringVisibility: true,
    categories: { select: { id: true, name: true, slug: true, isActive: true } },
    cohorts: { select: { id: true, status: true, authoringStatus: true, authoringVisibility: true } },
};

// Explicit select: only card fields plus visibility inputs. User rows are
// limited to PUBLIC_USER_SELECT, so no password hash or email is ever loaded.
const COURSE_SELECT = {
    id: true,
    title: true,
    description: true,
    level: true,
    estimatedMinutes: true,
    coverImagePath: true,
    ...PUBLIC_VISIBILITY_SELECT,
    course_instructors: { select: { organization_users: { select: { users: { select: PUBLIC_USER_SELECT } } } } },
    _count: { select: { enrollments: { where: { status: { in: COUNTED_ENROLLMENT_STATUSES } } } } },
};

/** The documented `GET /api/catalog/courses` item keys. */
export const COURSE_CARD_KEYS = ['id', 'title', 'description', 'category', 'level', 'format', 'free', 'instructors', 'coverUrl', 'estimatedMinutes', 'enrollmentCount'];

export function isPublicCourse(course) {
    if (!course || course.deletedAt) return false;
    return course.authoringType ? isCatalogueVisible(course)
        : course.publishStatus === 'published' && course.visibility === 'public' && course.categories?.isActive === true
            && Array.isArray(course.cohorts) && course.cohorts.some((round) => round.status === 'open');
}

export function courseFormat(course) {
    const type = String(course?.authoringType || '').toLowerCase();
    if (type === 'media') return 'media';
    if (type === 'exam') return 'exam';
    if (type === 'tincan') return 'tincan';
    if (type === 'classroom') return 'classroom';
    return 'video';
}

function instructor(item) {
    const user = item?.organization_users?.users;
    return user ? { id: Number(user.id), name: publicUserName(user) } : null;
}

/** Maps a course row to the public card; every key is listed explicitly. */
export function toCourseCard(course) {
    return {
        id: Number(course.id), title: course.title, description: course.description || '',
        category: course.categories ? { id: Number(course.categories.id), name: course.categories.name, slug: course.categories.slug } : null,
        level: course.level, format: courseFormat(course), free: true,
        instructors: (course.course_instructors || []).map(instructor).filter(Boolean),
        coverUrl: coverUrlFor(course.coverImagePath), estimatedMinutes: course.estimatedMinutes || null,
        enrollmentCount: Number(course._count?.enrollments || 0),
    };
}

export async function listPublicCourses() {
    const organizationId = await ensureDefaultOrganization();
    const courses = await prisma.course.findMany({
        where: { organization_id: organizationId, deletedAt: null, categories: { is: { isActive: true } } },
        select: COURSE_SELECT,
        orderBy: { id: 'desc' },
    });
    return courses.filter(isPublicCourse);
}

export async function listPublicPaths() {
    const organizationId = await ensureDefaultOrganization();
    return prisma.learning_paths.findMany({
        where: { organization_id: organizationId, status: 'published' },
        select: { id: true, title: true, description: true, level: true, cover_path: true, outcome_line: true },
        orderBy: { id: 'desc' },
    });
}
