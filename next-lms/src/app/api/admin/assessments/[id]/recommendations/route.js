import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest, assessmentExists, assessmentNotFound,
    auditAssessmentChange,
    normalizeAssessmentLevel,
    normalizeCourseIds,
    parseAssessmentParam,
    requireAssessmentAdmin,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function assessmentIdFrom(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** Create a recommendation for a skill-level pair. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await assessmentIdFrom(context);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const skillId = parseAssessmentParam(body.skillId);
    const level = normalizeAssessmentLevel(body.level);
    const learningPathId = body.learningPathId == null ? null : parseAssessmentParam(body.learningPathId);
    const courseIds = normalizeCourseIds(body.courseIds ?? []);
    const priority = body.priority === undefined ? 0 : Number(body.priority);
    if (!skillId || !level || (body.learningPathId != null && !learningPathId) || !courseIds || !Number.isInteger(priority)) {
        return assessmentBadRequest('Invalid recommendation fields.');
    }
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
    if (!skill) return assessmentBadRequest('Skill does not belong to this assessment.');
    try {
        const recommendation = await prisma.assessmentRecommendation.create({
            data: { assessmentId, skillId, level, learningPathId, courseIds, priority },
        });
        await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_RECOMMENDATION', recommendation.id, 'Created recommendation');
        return NextResponse.json(recommendation, { status: 201 });
    } catch (error) {
        if (error?.code === 'P2002') return assessmentBadRequest('This skill already has that level recommendation.');
        throw error;
    }
}
