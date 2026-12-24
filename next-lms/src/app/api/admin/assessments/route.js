import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assessmentSelect } from '@/lib/assessment/repository';
import {
    assessmentBadRequest,
    auditAssessmentChange,
    normalizeAssessmentInput,
    requireAssessmentAdmin,
    withAssessmentErrors,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

/** List assessments for administrators. */
export const GET = withAssessmentErrors(async function GET(request) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;

    const assessments = await prisma.assessment.findMany({
        orderBy: { updatedAt: 'desc' },
        select: { ...assessmentSelect, _count: { select: { skills: true, questions: true, results: true } } },
    });
    return NextResponse.json(assessments);
});

/** Create a draft assessment. */
export const POST = withAssessmentErrors(async function POST(request) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;

    const data = normalizeAssessmentInput(body, true);
    if (!data) return assessmentBadRequest('ข้อมูลแบบประเมินไม่ถูกต้อง');
    const assessment = await prisma.assessment.create({
        data: { ...data, createdById: session.uid },
        select: assessmentSelect,
    });
    await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT', assessment.id, 'Created assessment');
    return NextResponse.json(assessment, { status: 201 });
});
