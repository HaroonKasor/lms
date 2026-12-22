import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { bookJsonError } from '@/lib/books/errors';
import { learnerPackage, learnerProgressView, packagePublic } from '@/lib/lesson-packages/service';

/**
 * GET /api/lesson-packages/:id: the PUBLISHED package (never answer keys) and
 * the learner's progress, including per-page reading state (Phase 6 gap 7).
 * `progress` is null until the learner sends the first beacon or answer.
 */
export async function GET(request, { params }) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const { id } = await params;
        const { item } = await learnerPackage(Number(id), session);
        const row = await prisma.lessonProgress.findUnique({
            where: { userId_packageId: { userId: session.uid, packageId: item.id } },
            select: { currentPage: true, completed: true, score: true, quizAnswers: true, updatedAt: true },
        });
        return Response.json({ package: packagePublic(item), progress: row ? learnerProgressView(item.pages, row) : null });
    } catch (error) {
        return bookJsonError(error);
    }
}
