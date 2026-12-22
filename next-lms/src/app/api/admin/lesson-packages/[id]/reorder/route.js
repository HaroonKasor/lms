import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { beginDraftEdit, ownedPackage } from '@/lib/lesson-packages/service';

/** POST /api/admin/lesson-packages/:id/reorder { pageIds }: reorders the draft. */
export async function POST(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const parsed = await readJsonBody(request);
        if (parsed.response) return parsed.response;
        const { id } = await params;
        const pkg = await ownedPackage(Number(id), auth.session);
        const ids = parsed.data.pageIds;
        if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'number' || !Number.isSafeInteger(x))) throw bookError('INVALID_ORDER', 'pageIds ต้องเป็นรายการตัวเลข');
        const pages = await prisma.lessonPage.findMany({ where: { packageId: pkg.id }, select: { id: true } });
        if (ids.length !== pages.length || new Set(ids).size !== ids.length || pages.some((p) => !ids.includes(Number(p.id)))) throw bookError('INVALID_ORDER', 'รายการหน้าไม่ครบถ้วน');
        await prisma.$transaction(async (tx) => {
            await beginDraftEdit(tx, pkg);
            for (let i = 0; i < ids.length; i += 1) await tx.lessonPage.update({ where: { id: ids[i] }, data: { orderNo: -(i + 1) } });
            for (let i = 0; i < ids.length; i += 1) await tx.lessonPage.update({ where: { id: ids[i] }, data: { orderNo: i + 1 } });
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'REORDER', entity: 'LESSON_PACKAGE', entityId: pkg.id, message: 'เรียงหน้าบทเรียนใหม่' });
        return Response.json({ pageIds: ids });
    } catch (error) {
        return bookJsonError(error);
    }
}
