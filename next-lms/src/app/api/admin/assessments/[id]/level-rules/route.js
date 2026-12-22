import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest, assessmentExists, assessmentNotFound,
    auditAssessmentChange,
    normalizeAssessmentLevel,
    parseAssessmentParam,
    requireAssessmentAdmin,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function assessmentIdFrom(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** Create a level rule for an assessment skill. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await assessmentIdFrom(context);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const skillId = parseAssessmentParam(body.skillId);
    const level = normalizeAssessmentLevel(body.level);
    const minPercent = Number(body.minPercent);
    if (!skillId || !level || !Number.isInteger(minPercent) || minPercent < 0 || minPercent > 100) {
        return assessmentBadRequest('Invalid level rule fields.');
    }
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
    if (!skill) return assessmentBadRequest('Skill does not belong to this assessment.');
    try {
        const rule = await prisma.assessmentLevelRule.create({
            data: { assessmentId, skillId, level, minPercent },
        });
        await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_LEVEL_RULE', rule.id, 'Created assessment level rule');
        return NextResponse.json(rule, { status: 201 });
    } catch (error) {
        if (error?.code === 'P2002') return assessmentBadRequest('This skill already has that level rule.');
        throw error;
    }
}
