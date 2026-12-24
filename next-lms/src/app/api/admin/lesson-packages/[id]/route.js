import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { beginDraftEdit, ownedPackage, packageUsage, publishedContent, validatePackage } from '@/lib/lesson-packages/service';

async function context(request, body = false) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return { response: auth.response };
    if (!body) return auth;
    const parsed = await readJsonBody(request);
    return parsed.response ? { response: parsed.response } : { session: auth.session, body: parsed.data };
}

const DRAFT_PAGES_SELECT = {
    orderBy: { orderNo: 'asc' },
    select: {
        id: true, orderNo: true, type: true, markdown: true, imageRefs: true,
        questions: {
            orderBy: { orderNo: 'asc' },
            select: { id: true, orderNo: true, type: true, question: true, options: true, correctAnswers: true, feedback: true },
        },
    },
};

/**
 * The draft (live rows, with the answer key: authors only) plus publish state
 * and where it is used (Phase 6 gaps 3/4/5). Plain JSON: ids are numbers (a raw
 * Prisma row with BigInt ids cannot be serialised).
 */
async function adminView(id, version = 'draft') {
    const published = version === 'published';
    const item = await prisma.lessonPackage.findUnique({
        where: { id, deletedAt: null },
        select: {
            id: true, courseId: true, title: true, status: true, version: true, createdById: true,
            createdAt: true, updatedAt: true, publishedAt: true, draftDirty: true,
            ...(published ? { publishedSnapshot: true } : { pages: DRAFT_PAGES_SELECT }),
        },
    });
    if (!item) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    if (published && item.status !== 'published') throw bookError('LESSON_PACKAGE_NOT_PUBLISHED', 'บทเรียนนี้ยังไม่เผยแพร่', 404);
    const usage = await packageUsage(id);
    const { title, pages } = published ? await publishedContent(item) : item;
    return {
        id: Number(item.id),
        courseId: Number(item.courseId),
        title,
        status: item.status,
        version: item.version,
        createdById: Number(item.createdById),
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        publishedAt: item.publishedAt ?? null,
        editedAfterPublish: item.status === 'published' && Boolean(item.draftDirty),
        usage,
        requestedVersion: published ? 'published' : 'draft',
        pages: (pages || []).map((page) => ({
            id: Number(page.id), orderNo: page.orderNo, type: page.type, markdown: page.markdown || '', imageRefs: Array.isArray(page.imageRefs) ? page.imageRefs : [],
            questions: (page.questions || []).map((q) => ({ id: Number(q.id), orderNo: q.orderNo, type: q.type, question: q.question, options: q.options, correctAnswers: q.correctAnswers, feedback: q.feedback ?? null })),
        })),
    };
}

export async function GET(request, { params }) {
    try {
        const ctx = await context(request);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const pkg = await ownedPackage(/^\d+$/.test(String(id)) ? Number(id) : -1, ctx.session);
        const version = new URL(request.url).searchParams.get('version');
        if (version && version !== 'published') throw bookError('INVALID_VERSION', 'เวอร์ชันบทเรียนไม่ถูกต้อง', 400);
        if (version === 'published' && pkg.status !== 'published') throw bookError('LESSON_PACKAGE_NOT_PUBLISHED', 'บทเรียนนี้ยังไม่เผยแพร่', 404);
        return Response.json({ package: await adminView(pkg.id, version || 'draft') });
    } catch (error) {
        return bookJsonError(error);
    }
}

export async function PATCH(request, { params }) {
    try {
        const ctx = await context(request, true);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const pkg = await ownedPackage(/^\d+$/.test(String(id)) ? Number(id) : -1, ctx.session);
        const data = validatePackage(ctx.body, true);
        await prisma.$transaction(async (tx) => {
            await beginDraftEdit(tx, pkg);
            await tx.lessonPackage.update({ where: { id: pkg.id }, data });
        });
        await writeAdminAudit({ organizationId: ctx.session.organizationId, actorUserId: ctx.session.uid, action: 'UPDATE', entity: 'LESSON_PACKAGE', entityId: pkg.id, message: 'แก้ไขบทเรียน' });
        return Response.json({ package: await adminView(pkg.id) });
    } catch (error) {
        return bookJsonError(error);
    }
}

/**
 * Only an unbound draft is deleted (spec: "deletes a draft"). A package used by
 * a course section → 409 PACKAGE_IN_USE with the usage; a published one →
 * 409 PACKAGE_PUBLISHED (unpublish first).
 */
export async function DELETE(request, { params }) {
    try {
        const ctx = await context(request);
        if (ctx.response) return ctx.response;
        const { id } = await params;
        const pkg = await ownedPackage(/^\d+$/.test(String(id)) ? Number(id) : -1, ctx.session);
        const usage = await packageUsage(pkg.id);
        if (usage.length) throw bookError('PACKAGE_IN_USE', 'บทเรียนนี้ถูกใช้ในหลักสูตรอยู่ ยกเลิกการผูกกับบทเรียนในหลักสูตรก่อน', 409, { usage });
        if (pkg.status === 'published') throw bookError('PACKAGE_PUBLISHED', 'ยกเลิกการเผยแพร่ก่อนจึงจะลบได้', 409);
        await prisma.lessonPackage.update({ where: { id: pkg.id }, data: { deletedAt: new Date() } });
        await writeAdminAudit({ organizationId: ctx.session.organizationId, actorUserId: ctx.session.uid, action: 'DELETE', entity: 'LESSON_PACKAGE', entityId: pkg.id, message: 'ลบบทเรียน' });
        return new Response(null, { status: 204 });
    } catch (error) {
        return bookJsonError(error);
    }
}
