import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** List questions and options in their configured order. */
export async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    return NextResponse.json(await prisma.assessmentQuestion.findMany({
        where: { assessmentId },
        include: { options: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    }));
}

/** Add a single-choice question under one of the assessment's skills. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId) return assessmentBadRequest('Invalid assessment ID.');
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const skillId = parseAssessmentParam(body.skillId);
    const text = String(body.text || '').trim();
    if (!skillId || !text || text.length > 500) return assessmentBadRequest('Invalid question fields.');
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId } });
    if (!skill) return assessmentBadRequest('Skill does not belong to this assessment.');
    const question = await prisma.assessmentQuestion.create({
        data: {
            assessmentId,
            skillId,
            text,
            type: 'SINGLE_CHOICE',
            sortOrder: Number.isInteger(body.sortOrder) ? body.sortOrder : 0,
            isActive: body.isActive !== false,
        },
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_QUESTION', question.id, 'Created assessment question');
    return NextResponse.json(question, { status: 201 });
}
