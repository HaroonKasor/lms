import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { bookJsonError } from '@/lib/books/errors';
import { beginDraftEdit, ownedPackage, validatePage } from '@/lib/lesson-packages/service';

/** POST /api/admin/lesson-packages/:id/pages: adds a page to the draft. */
export async function POST(request, { params }) {
    try {
        const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (auth.response) return auth.response;
        const parsed = await readJsonBody(request);
        if (parsed.response) return parsed.response;
        const { id } = await params;
        const pkg = await ownedPackage(Number(id), auth.session);
        const data = validatePage(parsed.data);
        // New page: any question ids in the body are ignored (explicit fields below).
        const page = await prisma.$transaction(async (tx) => {
            await beginDraftEdit(tx, pkg);
            const orderNo = await tx.lessonPage.count({ where: { packageId: pkg.id } }) + 1;
            const created = await tx.lessonPage.create({ data: { packageId: pkg.id, orderNo, type: data.type, markdown: data.markdown, imageRefs: data.imageRefs } });
            const questions = data.questions.length
                ? await Promise.all(data.questions.map((q, i) => tx.lessonQuizQuestion.create({ data: { pageId: created.id, orderNo: i + 1, type: q.type, question: q.question, options: q.options, correctAnswers: q.correctAnswers, feedback: q.feedback }, select: { id: true } })))
                : [];
            return { ...created, questionIds: questions.map((question) => Number(question.id)) };
        });
        await writeAdminAudit({ organizationId: auth.session.organizationId, actorUserId: auth.session.uid, action: 'CREATE', entity: 'LESSON_PAGE', entityId: page.id, message: 'เพิ่มหน้าบทเรียน' });
        return Response.json({ page: { id: Number(page.id), orderNo: page.orderNo, type: page.type, questionIds: page.questionIds } }, { status: 201 });
    } catch (error) {
        return bookJsonError(error);
    }
}
