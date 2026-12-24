import prisma from '@/lib/prisma';

export const assessmentSelect = { id: true, slug: true, title: true, description: true, status: true, estimatedMinutes: true, createdAt: true, updatedAt: true };
export const skillSelect = { id: true, assessmentId: true, name: true, sortOrder: true };
export const questionSelect = { id: true, assessmentId: true, skillId: true, text: true, type: true, sortOrder: true, isActive: true };
export const optionSelect = { id: true, questionId: true, text: true, points: true, sortOrder: true };
export const ruleSelect = { id: true, assessmentId: true, skillId: true, level: true, minPercent: true };
export const recommendationSelect = { id: true, assessmentId: true, skillId: true, level: true, learningPathId: true, courseIds: true, priority: true };

const assessmentDetailSelect = {
    ...assessmentSelect,
    skills: { select: skillSelect, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
    questions: {
        select: { ...questionSelect, options: { select: optionSelect, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    },
    levelRules: { select: ruleSelect, orderBy: [{ minPercent: 'asc' }, { id: 'asc' }] },
    recommendations: { select: recommendationSelect, orderBy: [{ priority: 'asc' }, { id: 'asc' }] },
};

const assessmentInclude = {
    skills: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
    questions: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: { options: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    },
    levelRules: { orderBy: [{ minPercent: 'asc' }, { id: 'asc' }] },
    recommendations: { orderBy: [{ priority: 'asc' }, { id: 'asc' }] },
};

/** Fetch an assessment and all server-side scoring inputs. */
export async function findAssessmentBySlug(slug, options = {}) {
    const where = { slug: String(slug || '').trim() };
    if (options.publishedOnly) where.status = 'PUBLISHED';
    return prisma.assessment.findFirst({ where, include: assessmentInclude });
}

/** Fetch an assessment by its numeric identifier and scoring inputs. */
export async function findAssessmentById(id) {
    return prisma.assessment.findUnique({
        where: { id: Number(id) },
        select: assessmentDetailSelect,
    });
}

/** Shared include tree for assessment detail routes. */
export { assessmentInclude };
