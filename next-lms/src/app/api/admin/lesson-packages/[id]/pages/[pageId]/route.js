import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { beginDraftEdit, ownedPackage, validatePage } from '@/lib/lesson-packages/service';

const pageIdOf = (value) => (/^\d{1,15}$/.test(String(value)) ? Number(value) : -1);

/**
 * PATCH a draft page. Questions sent with their `id` are updated in place, so
 * their ids stay stable and learners' first answers (keyed by question id)
 * still match after the next publish (Phase 6 gap 5). Questions without an id
 * are new; questions of this page missing from the body are removed. An id
 * that is not a question of this page → 400 INVALID_QUIZ.
 */
export async function PATCH(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const parsed = await readJsonBody(request);
        if (parsed.response) return parsed.response;
        const { id, pageId } = await params;
        const pkg = await ownedPackage(Number(id), auth.session);
        const existing = await prisma.lessonPage.findFirst({ where: { id: pageIdOf(pageId), packageId: pkg.id } });
        if (!existing) throw bookError('LESSON_PAGE_NOT_FOUND', 'ไม่พบหน้าบทเรียน', 404);
        const data = validatePage(parsed.data);
        const kept = data.questions.filter((q) => q.id !== undefined).map((q) => q.id);
        if (new Set(kept).size !== kept.length) throw bookError('INVALID_QUIZ', 'รหัสคำถามซ้ำกัน');
        const page = await prisma.$transaction(async (tx) => {
            const current = await tx.lessonQuizQuestion.findMany({ where: { pageId: existing.id }, select: { id: true } });
            const currentIds = new Set(current.map((q) => Number(q.id)));
            if (kept.some((questionId) => !currentIds.has(questionId))) throw bookError('INVALID_QUIZ', 'คำถามที่ส่งมาไม่ได้อยู่ในหน้านี้');
            await beginDraftEdit(tx, pkg);
            await tx.lessonQuizQuestion.deleteMany({ where: { pageId: existing.id, id: { notIn: kept } } });
            // Free the (page, order) slots first: kept questions may change order.
            for (const questionId of kept) await tx.lessonQuizQuestion.update({ where: { id: questionId }, data: { orderNo: -questionId } });
            for (let i = 0; i < data.questions.length; i += 1) {
                const q = data.questions[i];
                const fields = { orderNo: i + 1, type: q.type, question: q.question, options: q.options, correctAnswers: q.correctAnswers, feedback: q.feedback };
                if (q.id !== undefined) await tx.lessonQuizQuestion.update({ where: { id: q.id }, data: fields });
                else await tx.lessonQuizQuestion.create({ data: { pageId: existing.id, ...fields } });
            }
            return tx.lessonPage.update({ where: { id: existing.id }, data: { type: data.type, markdown: data.markdown, imageRefs: data.imageRefs } });
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'UPDATE', entity: 'LESSON_PAGE', entityId: page.id, message: 'แก้ไขหน้าบทเรียน' });
        const questions = await prisma.lessonQuizQuestion.findMany({ where: { pageId: page.id }, orderBy: { orderNo: 'asc' }, select: { id: true, orderNo: true } });
        return Response.json({ page: { id: Number(page.id), orderNo: page.orderNo, type: page.type, questionIds: questions.map((q) => Number(q.id)) } });
    } catch (error) {
        return bookJsonError(error);
    }
}

export async function DELETE(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const { id, pageId } = await params;
        const pkg = await ownedPackage(Number(id), auth.session);
        const page = await prisma.lessonPage.findFirst({ where: { id: pageIdOf(pageId), packageId: pkg.id } });
        if (!page) throw bookError('LESSON_PAGE_NOT_FOUND', 'ไม่พบหน้าบทเรียน', 404);
        await prisma.$transaction(async (tx) => {
            await beginDraftEdit(tx, pkg);
            await tx.lessonPage.delete({ where: { id: page.id } });
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'DELETE', entity: 'LESSON_PAGE', entityId: page.id, message: 'ลบหน้าบทเรียน' });
        return new Response(null, { status: 204 });
    } catch (error) {
        return bookJsonError(error);
    }
}
