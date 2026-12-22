import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { loadRecommendationResources } from '@/lib/assessment/presentation';
import { findAssessmentBySlug } from '@/lib/assessment/repository';
import { scoreAssessment, selectAssessmentRecommendation } from '@/lib/assessment/scoring';
import { AssessmentAnswerError, validateAssessmentAnswers } from '@/lib/assessment/validation';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';

/** Re-score and store an authenticated learner's result. */
export async function POST(request, context) {
    const { session, response } = await requireSession(request);
    if (response) return response;

    const { data, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;

    const { slug } = await context.params;
    const assessment = await findAssessmentBySlug(slug, { publishedOnly: true });
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    try {
        const answers = validateAssessmentAnswers(assessment, data.answers);
        const skillScores = scoreAssessment(assessment, answers);
        const { recommendation } = selectAssessmentRecommendation(assessment, skillScores);
        const resources = await loadRecommendationResources(recommendation);
        const result = await prisma.assessmentResult.create({
            data: {
                assessmentId: assessment.id,
                userId: session.uid,
                answers,
                skillScores: skillScores.map(({ sortOrder, ...score }) => score),
                recommendedPathId: resources.recommendedPathId,
                recommendedCourseIds: resources.recommendedCourseIds,
            },
        });
        return NextResponse.json({
            id: Number(result.id),
            assessmentId: Number(result.assessmentId),
            skillScores: result.skillScores,
            recommendation: { path: resources.path, courses: resources.courses },
            createdAt: result.createdAt,
        }, { status: 201 });
    } catch (error) {
        if (error instanceof AssessmentAnswerError) {
            return NextResponse.json({ error: 'INVALID_ANSWERS' }, { status: 400 });
        }
        throw error;
    }
}
