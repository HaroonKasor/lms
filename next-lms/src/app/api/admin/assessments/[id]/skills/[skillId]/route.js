import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { skillSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, assessmentChildNotFound, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function params(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    return { assessmentId, assessmentFound: await assessmentExists(assessmentId, prisma), skillId: parseAssessmentParam(values.skillId) };
}

/** Edit a skill owned by this assessment. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, skillId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!skillId) return assessmentChildNotFound();
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId }, select: { id: true } });
    if (!skill) return assessmentChildNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.name !== undefined) {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 60) return assessmentBadRequest('ชื่อทักษะต้องมีความยาว 1–60 ตัวอักษร');
        data.name = name;
    }
    if (body.sortOrder !== undefined) {
        if (!isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
        data.sortOrder = body.sortOrder;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    const updated = await prisma.assessmentSkill.update({ where: { id: skillId }, data, select: skillSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_SKILL', skillId, 'Updated assessment skill');
    return NextResponse.json(updated);
});

/** Delete a skill and dependent questions, rules, and recommendations. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, skillId } = await params(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!skillId) return assessmentChildNotFound();
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId }, select: { id: true } });
    if (!skill) return assessmentChildNotFound();
    await prisma.assessmentSkill.delete({ where: { id: skillId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_SKILL', skillId, 'Deleted assessment skill');
    return NextResponse.json({ success: true });
});
