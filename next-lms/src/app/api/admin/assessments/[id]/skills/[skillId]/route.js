import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), skillId: parseAssessmentParam(values.skillId) };
}

/** Edit a skill owned by this assessment. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, skillId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
    if (!skill) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.name !== undefined) {
        const name = String(body.name || '').trim();
        if (!name || name.length > 60) return assessmentBadRequest('Skill name must be 1–60 characters.');
        data.name = name;
    }
    if (body.sortOrder !== undefined) {
        if (!Number.isInteger(body.sortOrder)) return assessmentBadRequest('sortOrder must be an integer.');
        data.sortOrder = body.sortOrder;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('No changes supplied.');
    const updated = await prisma.assessmentSkill.update({ where: { id: skillId }, data });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_SKILL', skillId, 'Updated assessment skill');
    return NextResponse.json(updated);
}

/** Delete a skill and dependent questions, rules, and recommendations. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, skillId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
    if (!skill) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await prisma.assessmentSkill.delete({ where: { id: skillId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_SKILL', skillId, 'Deleted assessment skill');
    return NextResponse.json({ success: true });
}
