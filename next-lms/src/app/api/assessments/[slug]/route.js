import { NextResponse } from 'next/server';
import { presentPublicAssessment } from '@/lib/assessment/presentation';
import { findAssessmentBySlug } from '@/lib/assessment/repository';

/** Return a published assessment without answer points. */
export async function GET(_request, context) {
    const { slug } = await context.params;
    const assessment = await findAssessmentBySlug(slug, { publishedOnly: true });
    if (!assessment) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const publicAssessment = presentPublicAssessment({
        ...assessment,
        questions: assessment.questions.filter((question) => question.isActive !== false),
    });
    return NextResponse.json(publicAssessment);
}
