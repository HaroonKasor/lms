import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { optionSelect, questionSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** List questions and options in their configured order. */
export const GET = withAssessmentErrors(async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId || !await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    return NextResponse.json(await prisma.assessmentQuestion.findMany({
        where: { assessmentId },
        select: { ...questionSelect, options: { select: optionSelect, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    }));
});

/** Add a single-choice question under one of the assessment's skills. */
export const POST = withAssessmentErrors(async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    if (body.sortOrder !== undefined && !isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') return assessmentBadRequest('สถานะการใช้งานไม่ถูกต้อง');
    const skillId = parseAssessmentParam(body.skillId);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!skillId || !text || text.length > 500) return assessmentBadRequest('ข้อมูลคำถามไม่ถูกต้อง');
    const skill = await prisma.assessmentSkill.findFirst({ where: { id: skillId, assessmentId }, select: { id: true } });
    if (!skill) return assessmentBadRequest('ทักษะนี้ไม่ได้อยู่ในแบบประเมินนี้');
    const question = await prisma.assessmentQuestion.create({
        data: {
            assessmentId,
            skillId,
            text,
            type: 'SINGLE_CHOICE',
            sortOrder: body.sortOrder ?? 0,
            isActive: body.isActive !== false,
        },
        select: questionSelect,
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_QUESTION', question.id, 'Created assessment question');
    return NextResponse.json(question, { status: 201 });
});
