import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { assessmentBadRequest, auditAssessmentChange, parseAssessmentParam, requireAssessmentAdmin, withAssessmentErrors, assessmentNotFound } from '@/lib/assessment/admin';
import { findAssessmentById, assessmentSelect } from '@/lib/assessment/repository';
import { validateAssessmentForPublish } from '@/lib/assessment/validation';

const PUBLISHABLE_STATUSES = ['DRAFT', 'PUBLISHED'];

function assessmentArchived() {
    return codedError(409, 'ASSESSMENT_ARCHIVED', 'ไม่สามารถเผยแพร่แบบประเมินที่เก็บถาวรแล้ว');
}

/** Validate and publish an assessment. */
export const POST = withAssessmentErrors(async function POST(request, context) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { id } = await context.params;
    const assessmentId = parseAssessmentParam(id);
    const assessment = assessmentId ? await findAssessmentById(assessmentId) : null;
    if (!assessment) return assessmentNotFound();
    if (!PUBLISHABLE_STATUSES.includes(assessment.status)) return assessmentArchived();

    const validation = validateAssessmentForPublish(assessment);
    if (!validation.valid) {
        const errorResponse = assessmentBadRequest('แบบประเมินยังไม่พร้อมเผยแพร่');
        return NextResponse.json({ ...(await errorResponse.json()), ...validation }, { status: errorResponse.status });
    }

    const result = await prisma.$transaction(async (tx) => {
        const { count } = await tx.assessment.updateMany({
            where: { id: assessmentId, status: { in: PUBLISHABLE_STATUSES } },
            data: { status: 'PUBLISHED' },
        });
        const current = await tx.assessment.findUnique({ where: { id: assessmentId }, select: assessmentSelect });
        return { count, current };
    });
    if (!result.current) return assessmentNotFound();
    if (!result.count && result.current.status !== 'PUBLISHED') return assessmentArchived();
    const updated = result.current;
    await auditAssessmentChange(session, 'PUBLISH', 'ASSESSMENT', assessmentId, 'Published assessment', { warnings: validation.warnings });
    return NextResponse.json({ assessment: updated, warnings: validation.warnings });
});
