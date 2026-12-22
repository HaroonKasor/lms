import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest,
    auditAssessmentChange,
    normalizeAssessmentInput,
    parseAssessmentParam,
    requireAssessmentAdmin,
} from '@/lib/assessment/admin';
import { findAssessmentById } from '@/lib/assessment/repository';
import { readJsonBody } from '@/lib/server/request-validation';

async function loadAssessment(context) {
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    if (!assessmentId) return { assessmentId: null, assessment: null };
    return { assessmentId, assessment: await findAssessmentById(assessmentId) };
}

/** Return one assessment with all administration data. */
export async function GET(request, context) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessment } = await loadAssessment(context);
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(assessment);
}

/** Update an assessment's editable metadata. */
export async function PATCH(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessment } = await loadAssessment(context);
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;
    const data = normalizeAssessmentInput(body);
    if (!data || Object.keys(data).length === 0) return assessmentBadRequest('Invalid assessment fields.');

    try {
        const updated = await prisma.assessment.update({ where: { id: assessmentId }, data });
        await auditAssessmentChange(session, 'UPDATE', 'ASSESSMENT', assessmentId, 'Updated assessment');
        return NextResponse.json(updated);
    } catch (error) {
        if (error?.code === 'P2002') return assessmentBadRequest('Assessment slug already exists.');
        throw error;
    }
}

/** Delete a draft assessment and its dependent draft content. */
export async function DELETE(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { assessmentId, assessment } = await loadAssessment(context);
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (assessment.status === 'PUBLISHED') {
        return assessmentBadRequest('Archive a published assessment instead of deleting it.');
    }
    await prisma.assessment.delete({ where: { id: assessmentId } });
    await auditAssessmentChange(session, 'DELETE', 'ASSESSMENT', assessmentId, 'Deleted assessment');
    return NextResponse.json({ success: true });
}
