// Server-credited progress for legacy section courses (YouTube / video / file
// sections on /courses/[id]/learn). Replaces the learner PATCH of enrolment
// status/progress that QA round 2 F1 closed. The client only reports beacons;
// the server credits time, decides section completion and recomputes the
// course from learning_progress, using the same anti-fraud rules as media.
import prisma from '@/lib/prisma';
import { COMPLETION_WATCH_RATIO } from '@/lib/media/progress';
import { evaluateMediaEnrollment } from '@/lib/media/access';
import { mediaPlayerCompleted } from '@/lib/media/completion';
import { applyQuizResult, hasPassedCourseQuiz } from '@/lib/server/quiz-completion';
import { withDeadlockRetry } from '@/lib/server/db-retry';

/** A file/document/web section completes after this much credited, visible time. */
export const DOCUMENT_MIN_DWELL_SEC = 30;
/** A client-reported duration shorter than this is ignored (cannot shrink the bar). */
export const MIN_CLIENT_DURATION_SEC = 30;
export const MAX_DURATION_SEC = 6 * 60 * 60;
/** Timed section whose length nobody knows: "ended" plus this much credited time. */
export const UNKNOWN_DURATION_MIN_WATCH_SEC = 120;
/** A video completes at this share of its length (same as media). */
export const COMPLETION_POSITION_RATIO = 0.95;

const ACTIVE_ENROLLMENT_STATUSES = ['enrolled', 'in_progress', 'completed'];

function metadataOf(asset) {
    const value = asset?.metadataJson;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** 'timed' | 'document' | 'quiz' | 'xapi', decided from server data only. */
/** Seconds of credited reading a book section needs per page (QA round 4 R4-1). */
export const BOOK_SECONDS_PER_PAGE = 10;

export function sectionKind(section) {
    // Bound content decides its own completion (QA round 4 R4-1): a lesson
    // package only through its own rules, a book through page-paced reading.
    if (section?.lessonPackageId) return 'package';
    if (section?.bookId) return 'book';
    if (String(section?.sectionType || '').toLowerCase() === 'quiz') return 'quiz';
    const asset = section?.asset || null;
    const meta = metadataOf(asset);
    const metaType = String(meta.type || '').toLowerCase();
    const assetType = String(asset?.assetType || '').toLowerCase();
    if (assetType === 'scorm' || assetType === 'xapi' || metaType === 'tincan' || (Array.isArray(meta.activities) && meta.activities.length > 0)) return 'xapi';
    if (assetType === 'video' || assetType === 'audio' || metaType === 'video') return 'timed';
    return 'document';
}

/** Length stored with the asset (seed/admin), never from the client. */
export function knownDurationSec(asset) {
    const meta = metadataOf(asset);
    const value = Number(meta.durationSec ?? meta.duration_sec);
    return Number.isFinite(value) && value > 0 && value <= MAX_DURATION_SEC ? value : null;
}

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * Pure rule for one beacon. state: the row's tracked values; input: the
 * validated beacon. Returns the next tracked values and completion.
 */
export function evaluateSectionBeacon({ kind, state = {}, input = {}, knownDuration = null, now = new Date(), book = null }) {
    const previousWatched = Math.max(0, Number(state.watchedSeconds) || 0);
    const previousPosition = Math.max(0, Number(state.trackedPositionSec) || 0);
    // Duration: the asset's own length wins; otherwise the first plausible
    // client report is locked (a later, smaller report cannot shrink it).
    let duration = knownDuration ?? (finite(state.trackedDurationSec) && state.trackedDurationSec > 0 ? state.trackedDurationSec : null);
    const reported = finite(input.durationSec);
    if (kind === 'timed' && duration === null && reported !== null && reported >= MIN_CLIENT_DURATION_SEC && reported <= MAX_DURATION_SEC) {
        duration = reported;
    }

    // Credit at most the wall clock since the last accepted beacon (no tolerance:
    // QA round 3 N6 measured ~1.85x with +3 s per beacon). The first beacon only
    // starts the clock.
    let credit = 0;
    if (state.lastBeaconAt) {
        const elapsed = Math.max(0, (now.getTime() - new Date(state.lastBeaconAt).getTime()) / 1000);
        credit = Math.min(Math.max(0, Number(input.watchedDelta) || 0), elapsed);
        if (duration) credit = Math.min(credit, duration);
        credit = Math.round(credit * 100) / 100;
    }
    const watchedSeconds = Math.round((previousWatched + credit) * 100) / 100;

    let position = finite(input.positionSec);
    if (position === null && finite(input.percent) !== null && duration) position = (Math.min(100, Math.max(0, input.percent)) / 100) * duration;
    if (input.ended === true && duration) position = duration;
    if (position !== null && duration) position = Math.min(position, duration);
    // The position may only advance as far as the time actually credited (N6).
    if (position !== null) position = Math.min(position, previousPosition + credit);
    const trackedPositionSec = Math.max(previousPosition, Math.max(0, position || 0));

    let completed;
    let ratio;
    if (kind === 'timed') {
        if (duration) {
            // Credited wall-clock time is the control (a position is a client
            // claim too). Players that report a position must also reach 95 %;
            // cross-origin embeds that cannot see the player report none.
            const positionReported = trackedPositionSec > 0;
            const watchedRatio = watchedSeconds / (duration * COMPLETION_WATCH_RATIO);
            const positionRatio = positionReported ? trackedPositionSec / (duration * COMPLETION_POSITION_RATIO) : Infinity;
            completed = watchedRatio >= 1 && positionRatio >= 1;
            ratio = Math.min(watchedRatio, positionRatio);
        } else {
            completed = input.ended === true && watchedSeconds >= UNKNOWN_DURATION_MIN_WATCH_SEC;
            ratio = watchedSeconds / UNKNOWN_DURATION_MIN_WATCH_SEC;
        }
    } else if (kind === 'book') {
        // A book completes after page-paced reading time AND reaching its last page.
        const needed = Math.max(DOCUMENT_MIN_DWELL_SEC, Number(book?.pageCount || 0) * BOOK_SECONDS_PER_PAGE);
        completed = watchedSeconds >= needed && Boolean(book?.lastPageReached);
        ratio = Math.min(watchedSeconds / needed, book?.lastPageReached ? 1 : 0.99);
    } else {
        completed = watchedSeconds >= DOCUMENT_MIN_DWELL_SEC;
        ratio = watchedSeconds / DOCUMENT_MIN_DWELL_SEC;
    }
    completed = Boolean(state.completed) || completed;
    const progressPercent = completed ? 100 : Math.min(99, Math.max(0, Math.floor((Number.isFinite(ratio) ? ratio : 0) * 100)));
    return { credit, watchedSeconds, trackedPositionSec, trackedDurationSec: duration, completed, progressPercent };
}

/** The caller's active enrolment in the section's course (same rule as media). */
export async function findSectionEnrollment({ userId, courseId, now = new Date(), db = prisma }) {
    const row = await db.enrollment.findFirst({
        where: { userId, courseId, status: { in: ACTIVE_ENROLLMENT_STATUSES } },
        select: {
            id: true, userId: true, courseId: true, status: true, progressPercent: true, startedAt: true, completedAt: true,
            learningStartAt: true, learningEndAt: true, cohorts: { select: { start_at: true, end_at: true } },
            courses: { select: { compatAutoApprove: true } },
        },
    });
    if (!row) {
        // A pending request answers PENDING_APPROVAL, as the player does (P7-BUG-003).
        const pending = await db.enrollment.findFirst({ where: { userId, courseId, status: 'pending' }, select: { id: true } });
        return { allowed: false, reason: pending ? 'PENDING_APPROVAL' : 'NOT_ENROLLED', enrollment: null };
    }
    const { courses, ...enrollment } = row;
    const decision = evaluateMediaEnrollment(enrollment, {
        autoApproveByCourseId: { [enrollment.courseId]: courses?.compatAutoApprove },
        now,
    });
    return { ...decision, enrollment: decision.allowed ? enrollment : null };
}

/** Lock the section against an authoring rebind before inserting progress. */
export async function lockSectionProgressBinding(tx, { id, courseId, sectionType, lessonPackageId, bookId }) {
    const [row] = await tx.$queryRaw`SELECT id FROM sections WHERE id = ${id}
        AND course_id = ${courseId} AND is_active = TRUE AND section_type = ${sectionType}
        AND lesson_package_id <=> ${lessonPackageId ?? null} AND book_id <=> ${bookId ?? null} FOR UPDATE`;
    return Boolean(row);
}

function progressConflict() {
    return Object.assign(new Error('Progress beacon conflict'), { code: 'PROGRESS_BUSY' });
}

/**
 * Applies one beacon to the (enrolment, section) row with a compare-and-swap
 * on last_beacon_at, so two parallel beacons cannot both be credited for the
 * same wall-clock interval. Raw SQL for the beacon columns keeps this working
 * on a Prisma client generated before they existed.
 */
export async function applySectionBeacon({ enrollment, section, kind, input, now = new Date(), attempts = 3, book = null }) {
    const knownDuration = knownDurationSec(section.asset);
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        const [row] = await prisma.$queryRaw`SELECT id, status, watched_seconds AS watchedSeconds, tracked_position_sec AS trackedPositionSec, tracked_duration_sec AS trackedDurationSec, last_beacon_at AS lastBeaconAt FROM learning_progress WHERE enrollment_id = ${enrollment.id} AND section_id = ${section.id} LIMIT 1`;
        if (!row) {
            try {
                await withDeadlockRetry(() => prisma.$transaction(async (tx) => {
                    if (!await lockSectionProgressBinding(tx, { ...section, courseId: enrollment.courseId })) throw progressConflict();
                    await tx.learningProgress.create({
                        data: { enrollmentId: enrollment.id, courseId: enrollment.courseId, sectionId: section.id, status: 'in_progress', progressPercent: 0 },
                        select: { id: true },
                    });
                }, { isolationLevel: 'ReadCommitted' }));
            } catch (error) {
                if (error?.code !== 'P2002') throw error;
            }
            continue;
        }
        const state = {
            watchedSeconds: Number(row.watchedSeconds) || 0,
            trackedPositionSec: Number(row.trackedPositionSec) || 0,
            trackedDurationSec: row.trackedDurationSec === null ? null : Number(row.trackedDurationSec),
            lastBeaconAt: row.lastBeaconAt || null,
            completed: String(row.status) === 'completed',
        };
        const next = evaluateSectionBeacon({ kind, state, input, knownDuration, now, book });
        const status = next.completed ? 'completed' : 'in_progress';
        const updated = await prisma.$executeRaw`UPDATE learning_progress SET watched_seconds = ${next.watchedSeconds}, tracked_position_sec = ${next.trackedPositionSec}, tracked_duration_sec = ${next.trackedDurationSec}, last_beacon_at = ${now}, status = ${status}, progress_percent = ${next.progressPercent}, completion = ${next.completed} WHERE id = ${row.id} AND last_beacon_at <=> ${state.lastBeaconAt}`;
        if (Number(updated) === 1) {
            return { ...next, newlyCompleted: next.completed && !state.completed };
        }
    }
    throw progressConflict();
}

/**
 * Course progress from learning_progress: completed non-quiz active sections
 * over all of them. A course that has a quiz (quiz section or published quiz)
 * also needs a passed quiz: the sections stop at 99 % until then, and a pass
 * made before the sections were finished completes the course when the last
 * section is (security review M5).
 */
export async function recomputeLegacyCourse({ enrollment, courseId, userId }) {
    const [sections, publishedQuizzes, course] = await Promise.all([
        prisma.section.findMany({
            where: { courseId, isActive: true },
            select: { id: true, sectionType: true, lessonPackageId: true, bookId: true, book: { select: { pageCount: true } }, asset: { select: { assetType: true, metadataJson: true } } },
            orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
        }),
        prisma.quiz.count({ where: { courseId, status: 'published' } }),
        prisma.course.findUnique({ where: { id: courseId }, select: { id: true, title: true, hasCertificate: true, certificateMode: true, organization_id: true, mediaCourseId: true } }),
    ]);
    const trackable = sections.filter((section) => section.sectionType !== 'quiz');
    const hasQuiz = publishedQuizzes > 0 || trackable.length !== sections.length;
    // Server-credited columns only (progress_percent is also written by the
    // browser-reported /api/content/progress, so it is not used here).
    const rows = trackable.length
        ? await prisma.$queryRaw`SELECT section_id AS sectionId, status, watched_seconds AS watchedSeconds, tracked_duration_sec AS trackedDurationSec FROM learning_progress WHERE enrollment_id = ${enrollment.id}`
        : [];
    const bySection = new Map(rows.map((row) => [String(row.sectionId), row]));
    const done = new Set(rows.filter((row) => String(row.status) === 'completed').map((row) => String(row.sectionId)));
    const completedSections = trackable.filter((section) => done.has(String(section.id))).length;
    const partialSum = trackable.reduce((sum, section) => {
        const row = bySection.get(String(section.id));
        if (!row) return sum;
        if (done.has(String(section.id))) return sum + 1;
        const watched = Number(row.watchedSeconds) || 0;
        const kind = sectionKind(section);
        const duration = knownDurationSec(section.asset) ?? (Number(row.trackedDurationSec) || null);
        // A package section earns nothing until the package itself completes.
        if (kind === 'package') return sum;
        const needed = kind === 'timed'
            ? (duration ? duration * COMPLETION_WATCH_RATIO : UNKNOWN_DURATION_MIN_WATCH_SEC)
            : kind === 'book'
                ? Math.max(DOCUMENT_MIN_DWELL_SEC, Number(section.book?.pageCount || 0) * BOOK_SECONDS_PER_PAGE)
                : DOCUMENT_MIN_DWELL_SEC;
        return sum + Math.min(0.99, watched / needed);
    }, 0);
    // A media-bound course also needs its clips, by the media course's own rule,
    // even when no section carries the player projection.
    const sectionsDone = trackable.length > 0 && completedSections === trackable.length;
    const allDone = sectionsDone && (!course?.mediaCourseId || await mediaPlayerCompleted({ userId, mediaCourseId: course.mediaCourseId }));
    const alreadyCompleted = String(enrollment.status) === 'completed';

    if (allDone && course && (!hasQuiz || await hasPassedCourseQuiz({ enrollmentId: enrollment.id, courseId }))) {
        if (alreadyCompleted) return { progressPercent: 100, completed: true, certificate: null };
        const lastSection = trackable[trackable.length - 1];
        const certificate = await applyQuizResult({ quiz: { sectionId: lastSection.id, course }, enrollment, userId, passed: true });
        return { progressPercent: 100, completed: true, certificate };
    }
    if (alreadyCompleted) return { progressPercent: 100, completed: true, certificate: null };
    const percent = trackable.length ? Math.min(99, Math.floor((partialSum / trackable.length) * 100)) : 0;
    const progressPercent = Math.max(Number(enrollment.progressPercent) || 0, percent);
    try {
        await prisma.enrollment.update({
            // A partial recompute started before a concurrent completion cannot
            // overwrite a completed enrollment or reduce its credited progress.
            where: { id: enrollment.id, status: { in: ['enrolled', 'in_progress'] }, progressPercent: { lte: progressPercent } },
            data: {
                progressPercent,
                lastActivityAt: new Date(),
                ...(enrollment.status === 'enrolled' ? { status: 'in_progress' } : {}),
                ...(!enrollment.startedAt ? { startedAt: new Date() } : {}),
            },
        });
    } catch (error) {
        if (error?.code !== 'P2025') throw error;
        const current = await prisma.enrollment.findUnique({
            where: { id: enrollment.id },
            select: { status: true, progressPercent: true },
        });
        if (current?.status === 'completed') return { progressPercent: 100, completed: true, certificate: null };
        if (!current || !['enrolled', 'in_progress'].includes(current.status)) {
            const { quizEnrollmentError } = await import('@/lib/question-bank/errors');
            throw quizEnrollmentError('NOT_ACTIVE');
        }
        if (Number(current.progressPercent) > progressPercent) {
            return { progressPercent: Number(current.progressPercent), completed: false, certificate: null };
        }
        throw error;
    }
    return { progressPercent, completed: false, certificate: null };
}
