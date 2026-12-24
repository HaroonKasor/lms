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
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function assessmentIdFrom(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** Create a level rule for an assessment skill. */
export const POST = withAssessmentErrors(async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await assessmentIdFrom(context);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const skillId = parseAssessmentParam(body.skillId);
    const level = normalizeAssessmentLevel(body.level);
    const minPercent = body.minPercent;
    if (!skillId || !level || !Number.isInteger(minPercent) || minPercent < 0 || minPercent > 100) {
        return assessmentBadRequest('ข้อมูลเกณฑ์ระดับไม่ถูกต้อง');
    }
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId }, select: { id: true } });
    if (!skill) return assessmentBadRequest('ทักษะนี้ไม่ได้อยู่ในแบบประเมินนี้');
    const rule = await prisma.assessmentLevelRule.create({
        data: { assessmentId, skillId, level, minPercent },
        select: ruleSelect,
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_LEVEL_RULE', rule.id, 'Created assessment level rule');
    return NextResponse.json(rule, { status: 201 });
});
