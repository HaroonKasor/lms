import prisma from '@/lib/prisma';
import { dbJson } from '@/lib/question-bank/db-json';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { ownedPackage, packageUsage } from '@/lib/lesson-packages/service';

/**
 * POST /api/admin/lesson-packages/:id/unpublish: back to draft, hidden from
 * learners (Phase 6 gap 5). Refused while an ACTIVE course section uses it
 * (409 PACKAGE_IN_USE): learners of that course could no longer complete the
 * section. Learner progress rows are kept.
 */
export async function POST(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const { id } = await params;
        const item = await ownedPackage(Number(id), auth.session);
        if (item.status !== 'published') throw bookError('PACKAGE_NOT_PUBLISHED', 'บทเรียนนี้ยังไม่ได้เผยแพร่', 409);
        const usage = (await packageUsage(item.id)).filter((row) => row.active);
        if (usage.length) throw bookError('PACKAGE_IN_USE', 'บทเรียนนี้ถูกใช้ในหลักสูตรอยู่ ยกเลิกการผูกกับบทเรียนในหลักสูตรก่อน', 409, { usage });
        const updated = await prisma.lessonPackage.update({
            where: { id: item.id },
            data: { status: 'draft', publishedSnapshot: dbJson(null), publishedAt: null, draftDirty: false },
            select: { id: true, status: true, version: true },
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'UNPUBLISH', entity: 'LESSON_PACKAGE', entityId: item.id, message: 'ยกเลิกการเผยแพร่บทเรียน', details: { version: updated.version } });
        return Response.json({ package: { id: Number(updated.id), status: updated.status, version: updated.version, publishedAt: null, editedAfterPublish: false } });
    } catch (error) {
        return bookJsonError(error);
    }
}
