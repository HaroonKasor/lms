import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookJsonError } from '@/lib/books/errors';
import { packagePublic, validatePackage } from '@/lib/lesson-packages/service';

async function context(request, body = false) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return { response: auth.response };
    if (!body) return auth;
    const parsed = await readJsonBody(request);
    return parsed.response ? { response: parsed.response } : { session: auth.session, body: parsed.data };
}

/**
 * GET /api/admin/lesson-packages: the caller's packages (admin: all), newest edit first.
 * `editedAfterPublish` is true when a published package has draft changes that
 * learners do not see until it is published again (Phase 6 gaps 3/5).
 */
export async function GET(request) {
    try {
        const ctx = await context(request);
        if (ctx.response) return ctx.response;
        const packages = await prisma.lessonPackage.findMany({
            where: { deletedAt: null, ...(!ctx.session.isAdmin ? { createdById: ctx.session.uid } : {}) },
            select: {
                id: true, courseId: true, title: true, status: true, version: true, updatedAt: true, publishedAt: true, draftDirty: true,
                _count: { select: { pages: true, sections: true } },
            },
            orderBy: { updatedAt: 'desc' },
        });
        return Response.json({
            packages: packages.map((p) => ({
                id: Number(p.id),
                courseId: Number(p.courseId),
                title: p.title,
                status: p.status,
                version: p.version,
                pageCount: p._count.pages,
                updatedAt: p.updatedAt,
                publishedAt: p.publishedAt,
                editedAfterPublish: p.status === 'published' && p.draftDirty,
                usageCount: p._count.sections,
            })),
        });
    } catch (error) {
        return bookJsonError(error);
    }
}

export async function POST(request) {
    try {
        const ctx = await context(request, true);
        if (ctx.response) return ctx.response;
        const data = validatePackage(ctx.body);
        const course = await prisma.course.findFirst({ where: { id: data.courseId, deletedAt: null }, select: { id: true, createdById: true } });
        if (!course) throw Object.assign(new Error('ไม่พบหลักสูตร'), { code: 'COURSE_NOT_FOUND', status: 404 });
        if (!ctx.session.isAdmin && Number(course.createdById) !== Number(ctx.session.uid)) throw Object.assign(new Error('คุณจัดการได้เฉพาะหลักสูตรของตนเอง'), { code: 'COURSE_FORBIDDEN', status: 403 });
        const item = await prisma.lessonPackage.create({ data: { ...data, createdById: ctx.session.uid }, include: { pages: { include: { questions: true } } } });
        await writeAdminAudit({ organizationId: ctx.session.organizationId, actorUserId: ctx.session.uid, action: 'CREATE', entity: 'LESSON_PACKAGE', entityId: item.id, message: 'สร้างบทเรียน' });
        return Response.json({ package: packagePublic(item) }, { status: 201 });
    } catch (error) {
        return bookJsonError(error);
    }
}
