// Server-only: which of the learner's courses play in the media player
// (/courses/[id]/play). The notes API does not say, and a note's timestamp
// link depends on it. Read-only; scoped to the learner's own enrolments.
import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

export async function mediaCourseIdsFor(userId) {
    try {
        const organizationId = await ensureDefaultOrganization();
        const rows = await prisma.course.findMany({
            where: { mediaCourseId: { not: null }, enrollments: { some: { userId: Number(userId), organization_id: organizationId } } },
            select: { id: true },
        });
        return rows.map((row) => Number(row.id));
    } catch (error) {
        // Links then open the lesson page instead of the player; the list still works.
        console.error('[notes] media course lookup failed', { name: error?.name, code: error?.code });
        return [];
    }
}
