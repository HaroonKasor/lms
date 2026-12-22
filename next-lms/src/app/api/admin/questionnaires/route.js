import { NextResponse } from 'next/server';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';
import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { createQuestionnaire, isAdmin, mapQuestionnaire } from '@/lib/questionnaire/service';
import { questionnaireError } from '@/lib/questionnaire/errors';

async function context(request, body = false) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response && !auth.session) return { response: questionnaireError(401, 'UNAUTHORIZED') };
    const role = String(auth.session?.role || '').toUpperCase();
    if (!auth.session || (!auth.session.isAdmin && role !== 'ADMIN' && role !== 'INSTRUCTOR')) {
        return { response: questionnaireError(auth.session ? 403 : 401, auth.session ? 'FORBIDDEN' : 'UNAUTHORIZED') };
    }
    const organizationId = await ensureDefaultOrganization();
    if (!body) return { session: auth.session, organizationId };
    try {
        return { session: auth.session, organizationId, body: await readJsonCapped(request, 256 * 1024) };
    } catch (error) {
        return { response: isBodyTooLarge(error) ? payloadTooLargeResponse() : questionnaireError(400, 'INVALID_JSON') };
    }
}

function mapError(error) {
    const status = error?.code === 'NOT_FOUND' ? 404 : error?.code === 'FORBIDDEN' ? 403 : 400;
    return questionnaireError(status, error?.code || 'INTERNAL_ERROR', error?.field);
}

export async function GET(request) {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    try {
        const params = new URL(request.url).searchParams;
        const qRaw = params.get('q');
        const q = qRaw == null ? '' : qRaw.trim();
        if (q && (q.length < 2 || q.length > 100)) return questionnaireError(400, 'INVALID_QUERY', 'q');
        const status = params.get('status');
        if (status && !['enabled', 'disabled'].includes(status)) return questionnaireError(400, 'INVALID_QUERY', 'status');
        const page = Number(params.get('page') || 1);
        const pageSize = Number(params.get('pageSize') || 20);
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
            return questionnaireError(400, 'INVALID_PAGINATION', pageSize > 50 ? 'pageSize' : 'page');
        }
        const where = {
            organization_id: BigInt(ctx.organizationId), deletedAt: null,
            ...(status ? { enabled: status === 'enabled' } : {}),
            ...(!ctx.session.isAdmin ? { OR: [
                { createdById: ctx.session.uid },
                { courses: { some: { course_instructors: { some: { userId: ctx.session.uid, organization_id: ctx.organizationId } } } } },
            ] } : {}),
        };
        if (q) {
            const allItems = await prisma.questionnaire.findMany({
                where,
                orderBy: { updatedAt: 'desc' },
                include: { _count: { select: { sections: true, courses: true, responses: true } }, sections: { include: { _count: { select: { questions: true } } } } },
            });
            const filtered = allItems.filter((item) => item.title.includes(q));
            const items = filtered.slice((page - 1) * pageSize, page * pageSize);
            return NextResponse.json({
                items: items.map((item) => ({
                    id: Number(item.id), title: item.title,
                    questionCount: item.sections.reduce((sum, section) => sum + section._count.questions, 0),
                    courseCount: item._count.courses, responseCount: item._count.responses,
                    enabled: item.enabled, updatedAt: item.updatedAt, courseIds: (item.courses || []).map((course) => Number(course.id)),
                })),
                page, pageSize, total: filtered.length,
            });
        }
        const [total, items] = await prisma.$transaction([
            prisma.questionnaire.count({ where }),
            prisma.questionnaire.findMany({
                where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
                include: { _count: { select: { sections: true, courses: true, responses: true } }, sections: { include: { _count: { select: { questions: true } } } } },
            }),
        ]);
        return NextResponse.json({
            items: items.map((item) => ({
                id: Number(item.id), title: item.title,
                questionCount: item.sections.reduce((sum, section) => sum + section._count.questions, 0),
                courseCount: item._count.courses, responseCount: item._count.responses,
                    enabled: item.enabled, updatedAt: item.updatedAt, courseIds: (item.courses || []).map((course) => Number(course.id)),
            })),
            page, pageSize, total,
        });
    } catch (error) {
        console.error('[admin/questionnaires/GET]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

export async function POST(request) {
    const ctx = await context(request, true);
    if (ctx.response) return ctx.response;
    try {
        const created = await prisma.$transaction((tx) => createQuestionnaire(tx, ctx.organizationId, ctx.session.uid, ctx.body));
        await writeAdminAudit({ organizationId: ctx.organizationId, actorUserId: ctx.session.uid, action: 'CREATE', entity: 'QUESTIONNAIRE', entityId: created.id, message: 'Created questionnaire' });
        return NextResponse.json({ questionnaire: mapQuestionnaire(created) }, { status: 201 });
    } catch (error) {
        if (error?.code) return mapError(error);
        console.error('[admin/questionnaires/POST]', error instanceof Error ? error.message : 'unknown error');
        return questionnaireError(500, 'INTERNAL_ERROR');
    }
}

