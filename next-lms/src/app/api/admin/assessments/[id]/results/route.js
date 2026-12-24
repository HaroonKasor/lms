import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentExists, assessmentNotFound, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors } from '@/lib/assessment/admin';

function numberParam(value, fallback, min, max) {
    const number = Number(value);
    if (!Number.isInteger(number)) return fallback;
    return Math.max(min, Math.min(max, number));
}

/** Return a paged result report with per-skill level distributions, never answer data. */
export const GET = withAssessmentErrors(async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { searchParams } = new URL(request.url);
    const page = numberParam(searchParams.get('page'), 1, 1, 100000);
    const limit = numberParam(searchParams.get('limit'), 20, 1, 100);
    const skip = (page - 1) * limit;
    const [results, totalCount, skills, allResultScores] = await Promise.all([
        prisma.assessmentResult.findMany({
            where: { assessmentId },
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
            select: { id: true, userId: true, skillScores: true, recommendedPathId: true, recommendedCourseIds: true, createdAt: true },
        }),
        prisma.assessmentResult.count({ where: { assessmentId } }),
        prisma.assessmentSkill.findMany({ where: { assessmentId }, select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } }),
        prisma.assessmentResult.findMany({
            where: { assessmentId },
            select: { skillScores: true },
        }),
    ]);
    const levelDistribution = Object.fromEntries(skills.map((skill) => [String(skill.id), {
        skillId: Number(skill.id),
        skillName: skill.name,
        beginner: 0,
        intermediate: 0,
        advanced: 0,
    }]));
    for (const result of allResultScores) {
        for (const score of Array.isArray(result.skillScores) ? result.skillScores : []) {
            const distribution = levelDistribution[String(score.skillId)];
            if (distribution && ['beginner', 'intermediate', 'advanced'].includes(score.level)) {
                distribution[score.level] += 1;
            }
        }
    }
    return NextResponse.json({
        page,
        limit,
        totalCount,
        items: results.map((result) => ({
            id: Number(result.id),
            userId: Number(result.userId),
            skillScores: result.skillScores,
            recommendedPathId: result.recommendedPathId ? Number(result.recommendedPathId) : null,
            recommendedCourseIds: result.recommendedCourseIds,
            createdAt: result.createdAt,
        })),
        levelDistribution: Object.values(levelDistribution),
    });
});
