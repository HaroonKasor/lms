import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { questionnaireError } from '@/lib/questionnaire/errors';
import { getQuestionnaire, flattenQuestions, parseId, questionnaireAccess } from '@/lib/questionnaire/service';

export async function GET(request, { params }) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return questionnaireError(401, 'UNAUTHORIZED');
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    const courseRaw = new URL(request.url).searchParams.get('courseId');
    const courseId = courseRaw == null ? null : parseId(courseRaw);
    if (courseRaw != null && !courseId) return questionnaireError(400, 'INVALID_COURSE_ID', 'courseId');
    try {
        const organizationId = await ensureDefaultOrganization();
        const questionnaire = await getQuestionnaire(id, organizationId, { includeDisabled: true });
        if (!questionnaire) return questionnaireError(404, 'NOT_FOUND');
        // Same read rule as GET (QA round 5 R5-1). Outside admin, answers come only
        // from the courses the caller teaches; another course id is not found.
        const access = await questionnaireAccess({ questionnaire, session: auth.session, organizationId });
        if (!access.read) return questionnaireError(404, 'NOT_FOUND');
        const scope = access.courseIds === null ? null : access.courseIds.map(String);
        if (courseId && scope && !scope.includes(String(courseId))) return questionnaireError(404, 'NOT_FOUND', 'courseId');
        const courseFilter = courseId ? { courseId: BigInt(courseId) } : scope ? { courseId: { in: scope.map((value) => BigInt(value)) } } : {};
        const answers = await prisma.questionnaireAnswer.findMany({
            where: { response: { questionnaireId: questionnaire.id, ...courseFilter } },
            orderBy: { response: { submittedAt: 'desc' } },
            include: { response: { select: { submittedAt: true } }, option: { select: { id: true, label: true } } },
        });
        const output = flattenQuestions(questionnaire).map((question) => {
            const rows = answers.filter((answer) => answer.questionId === question.id);
            if (question.type === 'SCALE') {
                const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
                rows.forEach((row) => { if (row.scaleValue >= 1 && row.scaleValue <= 5) counts[row.scaleValue] += 1; });
                const total = Object.entries(counts).reduce((sum, [value, count]) => sum + Number(value) * count, 0);
                const count = Object.values(counts).reduce((sum, value) => sum + value, 0);
                return { questionId: Number(question.id), questionText: question.text, type: question.type, counts, average: count ? total / count : null };
            }
            if (question.type === 'CHOICE') {
                return { questionId: Number(question.id), questionText: question.text, type: question.type, counts: question.options.map((option) => ({ optionId: Number(option.id), label: option.label, count: rows.filter((row) => row.optionId === option.id).length })) };
            }
            return { questionId: Number(question.id), questionText: question.text, type: question.type, answers: rows.slice(0, 50).map((row) => ({ text: row.textValue, submittedAt: row.response.submittedAt })) };
        });
        return NextResponse.json({ questionnaireId: id, questions: output });
    } catch (error) {
        console.error('[admin/questionnaires/results]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}
