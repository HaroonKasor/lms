import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getOption(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    const optionId = parseAssessmentParam(values.optionId);
    const assessmentFound = await assessmentExists(assessmentId, prisma);
    const option = assessmentFound ? await prisma.assessmentOption.findFirst({
        where: { id: optionId, question: { assessmentId } },
    }) : null;
    return { assessmentFound, optionId, option };
}

/** Edit an option's label, score, or display order. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, optionId, option } = await getOption(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!option) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.text !== undefined) {
        const text = String(body.text || '').trim();
        if (!text || text.length > 200) return assessmentBadRequest('Option text must be 1–200 characters.');
        data.text = text;
    }
    if (body.points !== undefined) {
        const points = Number(body.points);
        if (!Number.isInteger(points) || points < 0 || points > 3) return assessmentBadRequest('Points must be 0–3.');
        data.points = points;
    }
    if (body.sortOrder !== undefined) {
        if (!Number.isInteger(body.sortOrder)) return assessmentBadRequest('sortOrder must be an integer.');
        data.sortOrder = body.sortOrder;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('No changes supplied.');
    const updated = await prisma.assessmentOption.update({ where: { id: optionId }, data });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_OPTION', optionId, 'Updated assessment option');
    return NextResponse.json(updated);
}

/** Delete an option. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, optionId, option } = await getOption(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!option) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await prisma.assessmentOption.delete({ where: { id: optionId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_OPTION', optionId, 'Deleted assessment option');
    return NextResponse.json({ success: true });
}
