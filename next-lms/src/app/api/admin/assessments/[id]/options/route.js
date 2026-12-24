import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { optionSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** Create an option for a question owned by this assessment. */
export const POST = withAssessmentErrors(async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    if (body.sortOrder !== undefined && !isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
    const questionId = parseAssessmentParam(body.questionId);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const points = body.points;
    if (!questionId || !text || text.length > 200 || !Number.isInteger(points) || points < 0 || points > 3) {
        return assessmentBadRequest('ข้อมูลตัวเลือกไม่ถูกต้อง');
    }
    const question = await prisma.assessmentQuestion.findFirst({ where: { id: questionId, assessmentId }, select: { id: true } });
    if (!question) return assessmentBadRequest('คำถามนี้ไม่ได้อยู่ในแบบประเมินนี้');
    const option = await prisma.assessmentOption.create({
        data: { questionId, text, points, sortOrder: body.sortOrder ?? 0 },
        select: optionSelect,
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_OPTION', option.id, 'Created assessment option');
    return NextResponse.json(option, { status: 201 });
});
