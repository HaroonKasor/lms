import prisma from '@/lib/prisma';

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
        include: assessmentInclude,
    });
}

/** Shared include tree for assessment detail routes. */
export { assessmentInclude };
