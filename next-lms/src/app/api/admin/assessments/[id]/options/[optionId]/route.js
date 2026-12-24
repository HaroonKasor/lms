import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { optionSelect } from '@/lib/assessment/repository';
import { assessmentBadRequest, assessmentExists, assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, assessmentChildNotFound, isAssessmentInteger } from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

async function getOption(context) {
    const values = await context.params;
    const assessmentId = parseAssessmentParam(values.id);
    const optionId = parseAssessmentParam(values.optionId);
    const assessmentFound = await assessmentExists(assessmentId, prisma);
    const option = assessmentFound && optionId ? await prisma.assessmentOption.findFirst({
        where: { id: optionId, question: { assessmentId } }, select: { id: true },
    }) : null;
    return { assessmentFound, optionId, option };
}

/** Edit an option's label, score, or display order. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, optionId, option } = await getOption(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!option) return assessmentChildNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = {};
    if (body.text !== undefined) {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text || text.length > 200) return assessmentBadRequest('ข้อความตัวเลือกต้องมีความยาว 1–200 ตัวอักษร');
        data.text = text;
    }
    if (body.points !== undefined) {
        const points = body.points;
        if (!Number.isInteger(points) || points < 0 || points > 3) return assessmentBadRequest('คะแนนต้องอยู่ระหว่าง 0–3');
        data.points = points;
    }
    if (body.sortOrder !== undefined) {
        if (!isAssessmentInteger(body.sortOrder)) return assessmentBadRequest('ลำดับต้องเป็นจำนวนเต็ม');
        data.sortOrder = body.sortOrder;
    }
    if (!Object.keys(data).length) return assessmentBadRequest('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    const updated = await prisma.assessmentOption.update({ where: { id: optionId }, data, select: optionSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT_OPTION', optionId, 'Updated assessment option');
    return NextResponse.json(updated);
});

/** Delete an option. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentFound, optionId, option } = await getOption(context);
    if (!assessmentFound) return assessmentNotFound();
    if (!option) return assessmentChildNotFound();
    await prisma.assessmentOption.delete({ where: { id: optionId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT_OPTION', optionId, 'Deleted assessment option');
    return NextResponse.json({ success: true });
});
