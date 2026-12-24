import { NextResponse } from 'next/server';
import { loadRecommendationResources } from '@/lib/assessment/presentation';
import { findAssessmentBySlug } from '@/lib/assessment/repository';
import { scoreAssessment, selectAssessmentRecommendation } from '@/lib/assessment/scoring';
import { AssessmentAnswerError, validateAssessmentAnswers } from '@/lib/assessment/validation';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';

function invalidAnswersResponse() {
    return NextResponse.json({ error: 'INVALID_ANSWERS' }, { status: 400 });
}

/** Score a visitor's assessment answers without persisting a result. */
export async function POST(request, context) {
    const { slug } = await context.params;
    const assessment = await findAssessmentBySlug(slug, { publishedOnly: true });
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const limit = takeRateLimitToken({
        key: `assessment-score:${assessment.slug}:${getRequestIp(request)}`,
        windowMs: 10 * 60 * 1000,
        maxAttempts: 20,
    });
    if (!limit.allowed) {
        return NextResponse.json(
            { error: 'RATE_LIMITED', retryAfterSeconds: limit.retryAfterSeconds },
            { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
        );
    }

    const { data, response } = await readJsonBody(request);
    if (response) return response;

    try {
        const answers = validateAssessmentAnswers(assessment, data.answers);
        const skillScores = scoreAssessment(assessment, answers);
        const { recommendation } = selectAssessmentRecommendation(assessment, skillScores);
        const resources = await loadRecommendationResources(recommendation);
        return NextResponse.json({
            skillScores: skillScores.map(({ sortOrder, ...score }) => score),
            recommendation: { path: resources.path, courses: resources.courses },
        });
    } catch (error) {
        if (error instanceof AssessmentAnswerError) return invalidAnswersResponse();
        throw error;
    }
}
