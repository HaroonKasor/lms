import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';
import { findAssessmentById } from '@/lib/assessment/repository';
import { validateAssessmentForPublish } from '@/lib/assessment/validation';

/** Validate and publish an assessment. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    const assessment = assessmentId ? await findAssessmentById(assessmentId) : null;
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const validation = validateAssessmentForPublish(assessment);
    if (!validation.valid) {
        return NextResponse.json({ error: 'PUBLISH_VALIDATION_FAILED', ...validation }, { status: 400 });
    }

    const updated = await prisma.assessment.update({ where: { id: assessmentId }, data: { status: 'PUBLISHED' } });
    await auditAssessmentChange(session, 'PUBLISH', 'ASSESSMENT', assessmentId, 'Published assessment', { warnings: validation.warnings });
    return NextResponse.json({ assessment: updated, warnings: validation.warnings });
}
