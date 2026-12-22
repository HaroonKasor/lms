import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { draftPages, ownedPackage, publishChecklist, snapshotOf } from '@/lib/lesson-packages/service';

/**
 * POST /api/admin/lesson-packages/:id/publish: validates the draft and makes it
 * what learners see (a new snapshot), version + 1 (Phase 6 gap 5).
 */
export async function POST(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const { id } = await params;
        const item = await ownedPackage(Number(id), auth.session);
        const checklist = await publishChecklist(item.id);
        if (!checklist.valid) throw bookError('PUBLISH_VALIDATION_FAILED', 'บทเรียนยังไม่พร้อมเผยแพร่', 422, { checklist: checklist.checks });
        const updated = await prisma.$transaction(async (tx) => {
            const row = await tx.lessonPackage.findUnique({ where: { id: item.id }, select: { title: true } });
            const snapshot = snapshotOf(row.title, await draftPages(item.id, tx));
            return tx.lessonPackage.update({
                where: { id: item.id },
                data: { status: 'published', version: { increment: 1 }, publishedSnapshot: snapshot, publishedAt: new Date(), draftDirty: false },
                select: { id: true, status: true, version: true, publishedAt: true },
            });
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'PUBLISH', entity: 'LESSON_PACKAGE', entityId: item.id, message: 'เผยแพร่บทเรียน', details: { version: updated.version } });
        return Response.json({ package: { id: Number(updated.id), status: updated.status, version: updated.version, publishedAt: updated.publishedAt, editedAfterPublish: false }, checklist: checklist.checks });
    } catch (error) {
        return bookJsonError(error);
    }
}
