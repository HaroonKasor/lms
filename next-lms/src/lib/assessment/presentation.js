import prisma from '@/lib/prisma';

function toNumberId(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
}

/** Remove scoring data before returning an assessment to a visitor. */
export function presentPublicAssessment(assessment) {
    return {
        id: toNumberId(assessment.id),
        slug: assessment.slug,
        title: assessment.title,
        description: assessment.description,
        estimatedMinutes: assessment.estimatedMinutes,
        skills: (assessment.skills || []).map((skill) => ({
            id: toNumberId(skill.id),
            name: skill.name,
            sortOrder: skill.sortOrder,
        })),
        questions: (assessment.questions || []).map((question) => ({
            id: toNumberId(question.id),
            skillId: toNumberId(question.skillId),
            text: question.text,
            type: question.type,
            sortOrder: question.sortOrder,
            options: (question.options || []).map((option) => ({
                id: toNumberId(option.id),
                text: option.text,
                sortOrder: option.sortOrder,
            })),
        })),
    };
}

function presentPath(path) {
    if (!path) return null;
    return {
        id: toNumberId(path.id),
        title: path.title,
        description: path.description,
        level: path.level,
        outcomeLine: path.outcome_line,
        coverPath: path.cover_path,
    };
}

function presentCourse(course) {
    return {
        id: toNumberId(course.id),
        title: course.title,
        description: course.description,
        level: course.level,
        estimatedMinutes: course.estimatedMinutes,
    };
}

/** Load public-only resources for an assessment recommendation or its fallback. */
export async function loadRecommendationResources(recommendation) {
    let learningPathId = recommendation?.learningPathId || null;
    let courseIds = Array.isArray(recommendation?.courseIds) ? recommendation.courseIds : [];
    let path = null;

    if (learningPathId) {
        path = await prisma.learning_paths.findFirst({
            where: { id: learningPathId, status: 'published' },
        });
    }

    // A configured recommendation can point at a deleted or unpublished path.
    // In that case keep any configured course recommendations, but still give
    // the learner the documented public beginner-path fallback.
    if (!path) {
        path = await prisma.learning_paths.findFirst({
            where: { status: 'published', level: 'beginner' },
            orderBy: { id: 'asc' },
        });
        learningPathId = path?.id || null;
    }

    const uniqueCourseIds = Array.from(new Set(courseIds.map(toNumberId).filter(Boolean))).slice(0, 3);
    const rows = uniqueCourseIds.length === 0
        ? []
        : await prisma.course.findMany({
            where: {
                id: { in: uniqueCourseIds },
                publishStatus: 'published',
                visibility: 'public',
            },
        });
    const coursesById = new Map(rows.map((course) => [String(course.id), course]));

    return {
        path: presentPath(path),
        courses: uniqueCourseIds
            .map((id) => coursesById.get(String(id)))
            .filter(Boolean)
            .map(presentCourse),
        recommendedPathId: toNumberId(learningPathId),
        recommendedCourseIds: uniqueCourseIds.filter((id) => coursesById.has(String(id))),
    };
}
