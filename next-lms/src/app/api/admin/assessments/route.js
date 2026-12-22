import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    assessmentBadRequest,
    auditAssessmentChange,
    normalizeAssessmentInput,
    requireAssessmentAdmin,
} from '@/lib/assessment/admin';
import { readJsonBody } from '@/lib/server/request-validation';

/** List assessments for administrators. */
export async function GET(request) {
    const { response } = await requireAssessmentAdmin(request);
    if (response) return response;

    const assessments = await prisma.assessment.findMany({
        orderBy: { updatedAt: 'desc' },
        include: { _count: { select: { skills: true, questions: true, results: true } } },
    });
    return NextResponse.json(assessments);
}

/** Create a draft assessment. */
export async function POST(request) {
    const { session, response } = await requireAssessmentAdmin(request);
    if (response) return response;
    const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
    if (invalidBodyResponse) return invalidBodyResponse;

    const data = normalizeAssessmentInput(body, true);
    if (!data) return assessmentBadRequest('Invalid assessment fields.');
    try {
        const assessment = await prisma.assessment.create({
            data: { ...data, createdById: session.uid },
        });
        await auditAssessmentChange(session, 'CREATE', 'ASSESSMENT', assessment.id, 'Created assessment');
        return NextResponse.json(assessment, { status: 201 });
    } catch (error) {
        if (error?.code === 'P2002') return assessmentBadRequest('Assessment slug already exists.');
        throw error;
    }
}
