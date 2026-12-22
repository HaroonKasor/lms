import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getQuestion(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    const questionId = parseAssessmentParam(values.questionId);
    const assessmentFound = await assessmentExists(assessmentId, prisma);
    const question = assessmentFound ? await prisma.assessmentQuestion.findFirst({ where: { id: questionId, assessmentId } }) : null;
    return { assessmentId, assessmentFound, questionId, question };
}

/** Update a question without changing its type. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessmentFound, questionId, question } = await getQuestion(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!question) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.text !== undefined) {
        const text = String(body.text || '').trim();
        if (!text || text.length > 500) return assessmentBadRequest('Question text must be 1–500 characters.');
        data.text = text;
    }
    if (body.skillId !== undefined) {
        const skillId = parseAssessmentParam(body.skillId);
        const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
        if (!skill) return assessmentBadRequest('Skill does not belong to this assessment.');
        data.skillId = skillId;
    }
    if (body.sortOrder !== undefined) {
        if (!Number.isInteger(body.sortOrder)) return assessmentBadRequest('sortOrder must be an integer.');
        data.sortOrder = body.sortOrder;
    }
    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);
    if (!Object.keys(data).length) return assessmentBadRequest('No changes supplied.');
    const updated = await prisma.assessmentQuestion.update({ where: { id: questionId }, data });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_QUESTION', questionId, 'Updated assessment question');
    return NextResponse.json(updated);
}

/** Delete a question and its options. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, questionId, question } = await getQuestion(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!question) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await prisma.assessmentQuestion.delete({ where: { id: questionId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_QUESTION', questionId, 'Deleted assessment question');
    return NextResponse.json({ success: true });
}
