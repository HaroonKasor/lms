import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { recommendationSelect } from '@/lib/assessment/repository';
import {
    assessmentBadRequest, assessmentExists, assessmentNotFound,
    auditAssessmentChange,
    normalizeCourseIds,
    parseAssessmentParam,
    requireAssessmentAdmin,
    withAssessmentErrors,
    assessmentChildNotFound,
    isAssessmentInteger,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), recommendationId: parseAssessmentParam(values.recommendationId) };
}

/** Update targets or priority for an existing recommendation. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, recommendationId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!recommendationId) return assessmentChildNotFound();
    const recommendation = await prisma.assessmentRecommendation.findFirst({
        where: { id: recommendationId, assessmentId }, select: { id: true },
    });
    if (!recommendation) return assessmentChildNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.learningPathId !== undefined) {
        const learningPathId = body.learningPathId == null ? null : parseAssessmentParam(body.learningPathId);
        if (body.learningPathId != null && !learningPathId) return assessmentBadRequest('รหัสเส้นทางการเรียนรู้ไม่ถูกต้อง');
        data.learningPathId = learningPathId;
    }
    if (body.courseIds !== undefined) {
        const courseIds = normalizeCourseIds(body.courseIds);
        if (!courseIds) return assessmentBadRequest('ระบุรหัสหลักสูตรที่ไม่ซ้ำกันได้สูงสุด 3 รายการ');
        data.courseIds = courseIds;
    }
    if (body.priority !== undefined) {
        if (!isAssessmentInteger(body.priority)) return assessmentBadRequest('ลำดับความสำคัญต้องเป็นจำนวนเต็ม');
        data.priority = body.priority;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    const updated = await prisma.assessmentRecommendation.update({ where: { id: recommendationId }, data, select: recommendationSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_RECOMMENDATION', recommendationId, 'Updated recommendation');
    return NextResponse.json(updated);
});

/** Delete a recommendation so the fallback becomes active. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, recommendationId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!recommendationId) return assessmentChildNotFound();
    const recommendation = await prisma.assessmentRecommendation.findFirst({
        where: { id: recommendationId, assessmentId }, select: { id: true },
    });
    if (!recommendation) return assessmentChildNotFound();
    await prisma.assessmentRecommendation.delete({ where: { id: recommendationId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_RECOMMENDATION', recommendationId, 'Deleted recommendation');
    return NextResponse.json({ success: true });
});
