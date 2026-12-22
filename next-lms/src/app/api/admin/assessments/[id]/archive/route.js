import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentNotFound, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin } from '@/lib/assessment/admin';

/** Archive an assessment so visitors can no longer access it. */
export async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    const assessment = assessmentId ? await prisma.assessment.findUnique({ where: { id: assessmentId } }) : null;
    if (!assessment) return assessmentNotFound();
    const updated = await prisma.assessment.update({ where: { id: assessmentId }, data: { status: 'ARCHIVED' } });
    await auditAssessmentChange(session, 'ARCHIVE', 'ASSESSMENT', assessmentId, 'Archived assessment');
    return NextResponse.json(updated);
}
