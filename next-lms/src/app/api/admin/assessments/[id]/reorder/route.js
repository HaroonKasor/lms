import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function validateOrder(ids, rows) {
    if (!Array.isArray(ids) || ids.length !== rows.length) return false;
    const expected = new Set(rows.map((row) => String(row.id)));
    return ids.every((id) => expected.has(String(id))) && new Set(ids.map(String)).size === ids.length;
}

/** Reorder skills, questions, or options belonging to this assessment. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    if (!assessmentId) return assessmentBadRequest('Invalid assessment ID.');
    if (!await assessmentExists(assessmentId, prisma)) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const entity = String(body.entity || '').trim().toLowerCase();
    const ids = body.ids;

    if (entity === 'skills') {
        const rows = await prisma.assessmentSkill.findMany({ where: { assessmentId } });
        if (!await validateOrder(ids, rows)) return assessmentBadRequest('ids must include every skill exactly once.');
        await prisma.$transaction(ids.map((id, sortOrder) => prisma.assessmentSkill.update({
            where: { id: Number(id) }, data: { sortOrder },
        })));
    } else if (entity === 'questions') {
        const rows = await prisma.assessmentQuestion.findMany({ where: { assessmentId } });
        if (!await validateOrder(ids, rows)) return assessmentBadRequest('ids must include every question exactly once.');
        await prisma.$transaction(ids.map((id, sortOrder) => prisma.assessmentQuestion.update({
            where: { id: Number(id) }, data: { sortOrder },
        })));
    } else if (entity === 'options') {
        const questionId = parseAssessmentParam(body.questionId);
        const question = await prisma.assessmentQuestion.findFirst({ where: { id: questionId, assessmentId } });
        if (!question) return assessmentBadRequest('Question does not belong to this assessment.');
        const rows = await prisma.assessmentOption.findMany({ where: { questionId } });
        if (!await validateOrder(ids, rows)) return assessmentBadRequest('ids must include every option exactly once.');
        await prisma.$transaction(ids.map((id, sortOrder) => prisma.assessmentOption.update({
            where: { id: Number(id) }, data: { sortOrder },
        })));
    } else {
        return assessmentBadRequest('entity must be skills, questions, or options.');
    }

    await auditAssessmentChange(session, 'REORDER', 'ASSESSMENT', assessmentId, 'Reordered assessment content', { entity });
    return NextResponse.json({ success: true });
}
