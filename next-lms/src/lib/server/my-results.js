// GET /api/me/results — one call for the L5.2 learning results page.
// Contract and the meaning of each number: docs/specs/phase2-learner.md.
import { resolveLegacyStatus } from '@/lib/server/enrollment-status';

const MAX_ROWS = 500;
// Reported playback above this multiple of a clip's length is not counted
// (the player reports watchedDelta; the server cannot see the screen).
const MAX_PLAYBACK_PER_CLIP_FACTOR = 2;

export const RESULTS_ENROLLMENT_SELECT = {
    id: true,
    courseId: true,
    status: true,
    progressPercent: true,
    startedAt: true,
    completedAt: true,
    lastActivityAt: true,
    courses: {
        select: {
            id: true,
            title: true,
            estimatedMinutes: true,
            mediaCourseId: true,
            mediaCourse: { select: { items: { select: { mediaItemId: true, mediaItem: { select: { durationSec: true } } } } } },
        },
    },
    learning_progress: { select: { sectionId: true, scoreRaw: true, scoreScaled: true, success: true, currentTime: true } },
    quiz_attempts: { select: { score: true, passed: true }, where: { submittedAt: { not: null } } },
};

function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(typeof value === 'object' && typeof value.toString === 'function' ? value.toString() : value);
    return Number.isFinite(n) ? n : null;
}

function percentFromProgress(row) {
    const scaled = toNumber(row.scoreScaled);
    const raw = toNumber(row.scoreRaw);
    if (scaled !== null) return Math.max(0, Math.min(100, scaled <= 1 ? scaled * 100 : scaled));
    if (raw !== null && raw <= 100) return Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw));
    return null;
}

/** Best submitted quiz attempt (passed first), else the best graded lesson score. */
export function bestScore(enrollment) {
    const attempts = (enrollment.quiz_attempts || [])
        .map((attempt) => ({ score: toNumber(attempt.score), passed: attempt.passed === true }))
        .filter((attempt) => attempt.score !== null)
        .sort((a, b) => Number(b.passed) - Number(a.passed) || b.score - a.score);
    if (attempts.length) return { scorePercent: Math.round(Math.max(0, Math.min(100, attempts[0].score))), passed: attempts[0].passed };
    const graded = (enrollment.learning_progress || [])
        .map((row) => ({ percent: percentFromProgress(row), success: row.success === true }))
        // Video lessons sometimes write scoreRaw 0 from a bootstrap statement.
        .filter((row) => row.percent !== null && (row.percent > 0 || row.success));
    if (!graded.length) return { scorePercent: null, passed: null };
    const best = graded.sort((a, b) => b.percent - a.percent)[0];
    return { scorePercent: Math.round(best.percent), passed: best.success };
}

/**
 * Study minutes for one enrolment and where they come from:
 *  - media courses: reported playback per clip (media_progress.watched_seconds),
 *    each clip capped at 2x its length;
 *  - section courses: the furthest playback position of each lesson
 *    (learning_progress.current_time), an approximation;
 *  - otherwise null (not measured), never an estimate.
 */
export function studyTime(enrollment, playbackByItem) {
    const course = enrollment.courses || {};
    if (course.mediaCourseId !== null && course.mediaCourseId !== undefined) {
        let seconds = 0;
        for (const item of course.mediaCourse?.items || []) {
            const watched = playbackByItem.get(String(item.mediaItemId)) || 0;
            const duration = Number(item.mediaItem?.durationSec || 0);
            seconds += duration > 0 ? Math.min(watched, duration * MAX_PLAYBACK_PER_CLIP_FACTOR) : watched;
        }
        return { studyMinutes: Math.round(seconds / 60), studyMinutesSource: 'media_playback' };
    }
    const positions = (enrollment.learning_progress || []).map((row) => toNumber(row.currentTime)).filter((value) => value !== null && value > 0);
    if (!positions.length) return { studyMinutes: null, studyMinutesSource: null };
    return { studyMinutes: Math.round(positions.reduce((sum, value) => sum + value, 0) / 60), studyMinutesSource: 'lesson_position' };
}

export async function buildMyResults(db, { userId, organizationId }) {
    const enrollments = await db.enrollment.findMany({
        where: { userId, organization_id: organizationId },
        select: RESULTS_ENROLLMENT_SELECT,
        orderBy: { enrolledAt: 'desc' },
        take: MAX_ROWS,
    });
    const mediaCourseIds = [...new Set(enrollments.map((row) => row.courses?.mediaCourseId).filter((id) => id !== null && id !== undefined).map(String))];
    const playback = mediaCourseIds.length
        ? await db.mediaProgress.findMany({
            where: { userId, mediaCourseId: { in: mediaCourseIds.map((id) => BigInt(id)) } },
            select: { mediaCourseId: true, mediaItemId: true, watchedSeconds: true },
        })
        : [];
    const playbackByCourse = new Map();
    for (const row of playback) {
        const key = String(row.mediaCourseId);
        if (!playbackByCourse.has(key)) playbackByCourse.set(key, new Map());
        playbackByCourse.get(key).set(String(row.mediaItemId), Number(row.watchedSeconds) || 0);
    }

    const courses = enrollments.map((enrollment) => {
        const status = resolveLegacyStatus(enrollment);
        const isMedia = enrollment.courses?.mediaCourseId !== null && enrollment.courses?.mediaCourseId !== undefined;
        const time = studyTime(enrollment, playbackByCourse.get(String(enrollment.courses?.mediaCourseId)) || new Map());
        const progress = status === 'COMPLETED' ? 100 : Math.max(0, Math.min(100, Math.round(toNumber(enrollment.progressPercent) || 0)));
        return {
            enrollmentId: Number(enrollment.id),
            courseId: Number(enrollment.courseId),
            title: enrollment.courses?.title || '',
            isMedia,
            status,
            progressPercent: progress,
            ...bestScore(enrollment),
            ...time,
            estimatedMinutes: enrollment.courses?.estimatedMinutes ?? null,
            startedAt: enrollment.startedAt,
            completedAt: enrollment.completedAt,
            lastActivityAt: enrollment.lastActivityAt,
        };
    });
    const measured = courses.filter((course) => course.studyMinutes !== null);
    return {
        courses,
        totals: {
            courses: courses.length,
            completed: courses.filter((course) => course.status === 'COMPLETED').length,
            inProgress: courses.filter((course) => ['APPROVED', 'LEARNING'].includes(course.status)).length,
            studyMinutes: measured.reduce((sum, course) => sum + course.studyMinutes, 0),
            studyMinutesComplete: measured.length === courses.length,
        },
    };
}
