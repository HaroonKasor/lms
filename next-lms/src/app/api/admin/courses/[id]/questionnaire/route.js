import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { authoringRequest, managedCourse } from '@/lib/course-authoring/route-utils';
import { questionnaireError } from '@/lib/questionnaire/errors';
import { parseId } from '@/lib/questionnaire/service';

export async function PUT(request, { params }) {
    const ctx = await authoringRequest(request, { body: true });
    if (ctx.response) return ctx.response;
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    if (!ctx.body || !Object.prototype.hasOwnProperty.call(ctx.body, 'questionnaireId')) return questionnaireError(400, 'INVALID_JSON');
    const questionnaireId = ctx.body.questionnaireId === null
        ? null
        : Number.isSafeInteger(ctx.body.questionnaireId) && ctx.body.questionnaireId > 0
            ? ctx.body.questionnaireId
            : null;
    if (ctx.body.questionnaireId !== null && !questionnaireId) return questionnaireError(400, 'INVALID_QUESTIONNAIRE', 'questionnaireId');
    try {
        const course = await managedCourse(id, ctx.organizationId, ctx.session);
        if (questionnaireId) {
            const questionnaire = await prisma.questionnaire.findFirst({
                where: { id: BigInt(questionnaireId), organization_id: BigInt(ctx.organizationId), deletedAt: null, enabled: true },
                select: { id: true },
            });
            if (!questionnaire) return questionnaireError(404, 'QUESTIONNAIRE_NOT_FOUND', 'questionnaireId');
        }
        await prisma.course.update({ where: { id: course.id }, data: { questionnaireId: questionnaireId ? BigInt(questionnaireId) : null } });
        await writeAdminAudit({ organizationId: ctx.organizationId, actorUserId: ctx.session.uid, action: 'UPDATE', entity: 'COURSE_QUESTIONNAIRE', entityId: course.id, message: 'Updated course questionnaire binding' });
        return NextResponse.json({ courseId: Number(course.id), questionnaireId });
    } catch (error) {
        const status = error?.code === 'COURSE_NOT_FOUND' ? 404 : error?.code === 'COURSE_FORBIDDEN' ? 403 : 500;
        if (error?.code) return questionnaireError(status, error.code);
        console.error('[admin/courses/questionnaire]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}
