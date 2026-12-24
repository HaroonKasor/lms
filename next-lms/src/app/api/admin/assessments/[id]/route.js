import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest,
    auditAssessmentChange,
    normalizeAssessmentInput,
    parseAssessmentParam,
    requireAssessmentAdmin,
    withAssessmentErrors,
    assessmentNotFound,
} from '@/lib/assessment/admin';
import { findAssessmentById, assessmentSelect } from '@/lib/assessment/repository';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';

async function loadAssessment(context) {
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    if (!assessmentId) return { assessmentId: null, assessment: null };
    return { assessmentId, assessment: await findAssessmentById(assessmentId) };
}

/** Return one assessment with all administration data. */
export const GET = withAssessmentErrors(async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessment } = await loadAssessment(context);
    if (!assessment) return assessmentNotFound();
    return NextResponse.json(assessment);
});

/** Update an assessment's editable metadata. */
export const PATCH = withAssessmentErrors(async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessment } = await loadAssessment(context);
    if (!assessment) return assessmentNotFound();
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = normalizeAssessmentInput(body);
    if (!data || Object.keys(data).length === 0) return assessmentBadRequest('ข้อมูลแบบประเมินไม่ถูกต้อง');

    const updated = await prisma.assessment.update({ where: { id: assessmentId }, data, select: assessmentSelect });
    await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT', assessmentId, 'Updated assessment');
    return NextResponse.json(updated);
});

/** Delete a draft assessment and its dependent draft content. */
export const DELETE = withAssessmentErrors(async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    if (!assessmentId) return assessmentNotFound();

    const blocked = await prisma.$transaction(async (tx) => {
        // Lock the parent before reading results. A status change or a new
        // result's foreign-key check must wait until this transaction ends.
        const [assessment] = await tx.$queryRaw`SELECT status FROM assessments WHERE id = ${assessmentId} FOR UPDATE`;
        if (!assessment) return assessmentNotFound();
        if (assessment.status !== 'DRAFT' || await tx.assessmentResult.findFirst({
            where: { assessmentId },
            select: { id: true },
        })) {
            return codedError(409, 'ASSESSMENT_IN_USE', 'ลบได้เฉพาะแบบประเมินฉบับร่างที่ยังไม่มีผลการประเมิน');
        }
        await tx.assessment.delete({ where: { id: assessmentId }, select: { id: true } });
        return null;
    });
    if (blocked) return blocked;
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT', assessmentId, 'Deleted assessment');
    return NextResponse.json({ success: true });
});
