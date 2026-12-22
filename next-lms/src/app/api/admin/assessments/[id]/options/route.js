import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** Create an option for a question owned by this assessment. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId) return assessmentBadRequest('Invalid assessment ID.');
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const questionId = parseAssessmentParam(body.questionId);
    const text = String(body.text || '').trim();
    const points = Number(body.points);
    if (!questionId || !text || text.length > 200 || !Number.isInteger(points) || points < 0 || points > 3) {
        return assessmentBadRequest('Invalid option fields.');
    }
    const question = await prisma.assessmentQuestion.findFirst({ where: { id: questionId, assessmentId } });
    if (!question) return assessmentBadRequest('Question does not belong to this assessment.');
    const option = await prisma.assessmentOption.create({
        data: { questionId, text, points, sortOrder: Number.isInteger(body.sortOrder) ? body.sortOrder : 0 },
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_OPTION', option.id, 'Created assessment option');
    return NextResponse.json(option, { status: 201 });
}
