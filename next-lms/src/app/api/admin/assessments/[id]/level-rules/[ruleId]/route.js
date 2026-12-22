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

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), ruleId: parseAssessmentParam(values.ruleId) };
}

/** Edit the threshold or level of a rule. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, ruleId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const rule = await prisma.assessmentLevelRule.findFirst({ where: { id: ruleId, assessmentId } });
    if (!rule) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.level !== undefined) {
        const level = normalizeAssessmentLevel(body.level);
        if (!level) return assessmentBadRequest('Invalid level.');
        data.level = level;
    }
    if (body.minPercent !== undefined) {
        const minPercent = Number(body.minPercent);
        if (!Number.isInteger(minPercent) || minPercent < 0 || minPercent > 100) {
            return assessmentBadRequest('minPercent must be 0–100.');
        }
        data.minPercent = minPercent;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('No changes supplied.');
    const updated = await prisma.assessmentLevelRule.update({ where: { id: ruleId }, data });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_LEVEL_RULE', ruleId, 'Updated assessment level rule');
    return NextResponse.json(updated);
}

/** Delete a level rule. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, ruleId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const rule = await prisma.assessmentLevelRule.findFirst({ where: { id: ruleId, assessmentId } });
    if (!rule) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await prisma.assessmentLevelRule.delete({ where: { id: ruleId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_LEVEL_RULE', ruleId, 'Deleted assessment level rule');
    return NextResponse.json({ success: true });
}
