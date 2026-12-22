// Extra per-enrolment fields for GET /api/enrollments (docs/specs/phase2-learner.md):
import { coverUrlFor } from '@/lib/course-authoring/cover-url';
// round name, course cover / level / minutes / media course id, and for media
// courses the learner's completed clips out of the course's current clips.

/** Added to the enrolment `select` (no user rows, no secrets). */
export const ENROLLMENT_EXTRA_COURSE_SELECT = {
    coverImagePath: true,
    level: true,
    estimatedMinutes: true,
    mediaCourseId: true,
    mediaCourse: { select: { items: { select: { mediaItemId: true } } } },
};

export const ENROLLMENT_EXTRA_SELECT = {
    cohorts: { select: { id: true, name: true } },
};

const key = (userId, mediaCourseId) => `${String(userId)}:${String(mediaCourseId)}`;

/**
 * Completed media items per (learner, media course), one query for the whole
 * list. Returns Map<"userId:mediaCourseId", Set<mediaItemId>>.
 */
export async function loadCompletedMediaItems(db, enrollments) {
    const pairs = new Map();
    for (const enrollment of enrollments || []) {
        const mediaCourseId = enrollment?.courses?.mediaCourseId;
        if (mediaCourseId === null || mediaCourseId === undefined) continue;
        pairs.set(key(enrollment.userId, mediaCourseId), { userId: enrollment.userId, mediaCourseId });
    }
    const done = new Map();
    if (pairs.size === 0) return done;
    const rows = await db.mediaProgress.findMany({
        where: { completed: true, OR: [...pairs.values()].map(({ userId, mediaCourseId }) => ({ userId, mediaCourseId })) },
        select: { userId: true, mediaCourseId: true, mediaItemId: true },
    });
    for (const row of rows) {
        const k = key(row.userId, row.mediaCourseId);
        if (!done.has(k)) done.set(k, new Set());
        done.get(k).add(String(row.mediaItemId));
    }
    return done;
}

/** The extra fields for one enrolment (strict JSON types). */
export function enrollmentExtras(enrollment, completedByKey = new Map()) {
    const course = enrollment?.courses || {};
    const mediaCourseId = course.mediaCourseId === null || course.mediaCourseId === undefined ? null : Number(course.mediaCourseId);
    let media = null;
    if (mediaCourseId !== null) {
        const itemIds = (course.mediaCourse?.items || []).map((item) => String(item.mediaItemId));
        const completed = completedByKey.get(key(enrollment.userId, course.mediaCourseId)) || new Set();
        media = { clipsDone: itemIds.filter((id) => completed.has(id)).length, clipsTotal: itemIds.length };
    }
    return {
        roundName: enrollment?.cohorts?.name ?? null,
        coverUrl: coverUrlFor(course.coverImagePath),
        mediaCourseId,
        level: course.level || null,
        estimatedMinutes: Number.isFinite(Number(course.estimatedMinutes)) && course.estimatedMinutes !== null ? Number(course.estimatedMinutes) : null,
        media,
    };
}
