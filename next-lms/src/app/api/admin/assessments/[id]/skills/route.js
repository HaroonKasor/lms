import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { skillSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** List an assessment's skills in display order. */
export const GET = withAssessmentErrors(async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    return NextResponse.json(await prisma.assessmentSkill.findMany({
        where: { assessmentId },
        select: skillSelect,
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    }));
});

/** Add a skill to an assessment. */
export const POST = withAssessmentErrors(async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    if (body.sortOrder !== undefined && !isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 60) return assessmentBadRequest('ชื่อทักษะต้องมีความยาว 1–60 ตัวอักษร');
    const skill = await prisma.assessmentSkill.create({
        data: { assessmentId, name, sortOrder: body.sortOrder ?? 0 },
        select: skillSelect,
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_SKILL', skill.id, 'Created assessment skill');
    return NextResponse.json(skill, { status: 201 });
});
