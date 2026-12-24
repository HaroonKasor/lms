import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ruleSelect } from '@/lib/assessment/repository';
import {
    assessmentBadRequest, assessmentExists, assessmentNotFound,
    auditAssessmentChange,
    normalizeAssessmentLevel,
    parseAssessmentParam,
    requireAssessmentAdmin,
    withAssessmentErrors,
    assessmentChildNotFound,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), ruleId: parseAssessmentParam(values.ruleId) };
}

/** Edit the threshold or level of a rule. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, ruleId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!ruleId) return assessmentChildNotFound();
    const rule = await prisma.assessmentLevelRule.findFirst({ where: { id: ruleId, assessmentId }, select: { id: true } });
    if (!rule) return assessmentChildNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.level !== undefined) {
        const level = normalizeAssessmentLevel(body.level);
        if (!level) return assessmentBadRequest('ระดับไม่ถูกต้อง');
        data.level = level;
    }
    if (body.minPercent !== undefined) {
        const minPercent = body.minPercent;
        if (!Number.isInteger(minPercent) || minPercent < 0 || minPercent > 100) {
            return assessmentBadRequest('เปอร์เซ็นต์ขั้นต่ำต้องอยู่ระหว่าง 0–100');
        }
        data.minPercent = minPercent;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    const updated = await prisma.assessmentLevelRule.update({ where: { id: ruleId }, data, select: ruleSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_LEVEL_RULE', ruleId, 'Updated assessment level rule');
    return NextResponse.json(updated);
});

/** Delete a level rule. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, ruleId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!ruleId) return assessmentChildNotFound();
    const rule = await prisma.assessmentLevelRule.findFirst({ where: { id: ruleId, assessmentId }, select: { id: true } });
    if (!rule) return assessmentChildNotFound();
    await prisma.assessmentLevelRule.delete({ where: { id: ruleId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_LEVEL_RULE', ruleId, 'Deleted assessment level rule');
    return NextResponse.json({ success: true });
});
