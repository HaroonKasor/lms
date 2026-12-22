import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getAssessmentId(context) {
    const { id } = await context.params;
    return parseAssessmentParam(id);
}

/** List an assessment's skills in display order. */
export async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId) return assessmentBadRequest('Invalid assessment ID.');
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    return NextResponse.json(await prisma.assessmentSkill.findMany({
        where: { assessmentId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    }));
}

/** Add a skill to an assessment. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const assessmentId = await getAssessmentId(context);
    if (!assessmentId) return assessmentBadRequest('Invalid assessment ID.');
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const name = String(body.name || '').trim();
    if (!name || name.length > 60) return assessmentBadRequest('Skill name must be 1–60 characters.');
    const skill = await prisma.assessmentSkill.create({
        data: { assessmentId, name, sortOrder: Number.isInteger(body.sortOrder) ? body.sortOrder : 0 },
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT_SKILL', skill.id, 'Created assessment skill');
    return NextResponse.json(skill, { status: 201 });
}
