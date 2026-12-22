import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest, assessmentExists, assessmentNotFound,
    auditAssessmentChange,
    normalizeCourseIds,
    parseAssessmentParam,
    requireAssessmentAdmin,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), recommendationId: parseAssessmentParam(values.recommendationId) };
}

/** Update targets or priority for an existing recommendation. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, recommendationId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const recommendation = await prisma.assessmentRecommendation.findFirst({
        where: { id: recommendationId, assessmentId },
    });
    if (!recommendation) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.learningPathId !== undefined) {
        const learningPathId = body.learningPathId == null ? null : parseAssessmentParam(body.learningPathId);
        if (body.learningPathId != null && !learningPathId) return assessmentBadRequest('Invalid learningPathId.');
        data.learningPathId = learningPathId;
    }
    if (body.courseIds !== undefined) {
        const courseIds = normalizeCourseIds(body.courseIds);
        if (!courseIds) return assessmentBadRequest('courseIds must contain at most 3 unique IDs.');
        data.courseIds = courseIds;
    }
    if (body.priority !== undefined) {
        if (!Number.isInteger(body.priority)) return assessmentBadRequest('priority must be an integer.');
        data.priority = body.priority;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('No changes supplied.');
    const updated = await prisma.assessmentRecommendation.update({ where: { id: recommendationId }, data });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_RECOMMENDATION', recommendationId, 'Updated recommendation');
    return NextResponse.json(updated);
}

/** Delete a recommendation so the fallback becomes active. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, recommendationId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const recommendation = await prisma.assessmentRecommendation.findFirst({
        where: { id: recommendationId, assessmentId },
    });
    if (!recommendation) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await prisma.assessmentRecommendation.delete({ where: { id: recommendationId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_RECOMMENDATION', recommendationId, 'Deleted recommendation');
    return NextResponse.json({ success: true });
}
