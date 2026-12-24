import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { questionSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, assessmentChildNotFound, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getQuestion(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    const questionId = parseAssessmentParam(values.questionId);
    const assessmentFound = await assessmentExists(assessmentId, prisma);
    const question = assessmentFound && questionId ? await prisma.assessmentQuestion.findFirst({ where: { id: questionId, assessmentId }, select: { id: true } }) : null;
    return { assessmentId, assessmentFound, questionId, question };
}

/** Update a question without changing its type. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, questionId, question } = await getQuestion(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!question) return assessmentChildNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.text !== undefined) {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text || text.length > 500) return assessmentBadRequest('ข้อความคำถามต้องมีความยาว 1–500 ตัวอักษร');
        data.text = text;
    }
    if (body.skillId !== undefined) {
        const skillId = parseAssessmentParam(body.skillId);
        const skill = skillId ? await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId }, select: { id: true } }) : null;
        if (!skill) return assessmentBadRequest('ทักษะนี้ไม่ได้อยู่ในแบบประเมินนี้');
        data.skillId = skillId;
    }
    if (body.sortOrder !== undefined) {
        if (!isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
        data.sortOrder = body.sortOrder;
    }
    if (body.isActive !== undefined) {
        if (typeof body.isActive !== 'boolean') return assessmentBadRequest('สถานะการใช้งานไม่ถูกต้อง');
        data.isActive = body.isActive;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    const updated = await prisma.assessmentQuestion.update({ where: { id: questionId }, data, select: questionSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_QUESTION', questionId, 'Updated assessment question');
    return NextResponse.json(updated);
});

/** Delete a question and its options. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, questionId, question } = await getQuestion(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!question) return assessmentChildNotFound();
    await prisma.assessmentQuestion.delete({ where: { id: questionId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_QUESTION', questionId, 'Deleted assessment question');
    return NextResponse.json({ success: true });
});
