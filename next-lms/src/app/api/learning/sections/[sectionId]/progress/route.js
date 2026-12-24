import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { readJsonBody } from '@/lib/server/request-validation';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { isProgressContentionError, PROGRESS_BUSY_MESSAGE } from '@/lib/server/db-retry';
import { progressUnavailableResponse } from '@/lib/question-bank/errors';
import { completePackageSection } from '@/lib/lesson-packages/service';
import { applySectionBeacon, findSectionEnrollment, recomputeLegacyCourse, sectionKind } from '@/lib/learning/section-progress';

// The learn page beacons about every 10 s plus play/pause/end flushes.
const BEACON_RATE = { windowMs: 60_000, maxAttempts: 20 };
const BODY_KEYS = new Set(['watchedDelta', 'positionSec', 'percent', 'durationSec', 'ended']);
const ACCESS_MESSAGES = {
    NOT_ENROLLED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อน',
    NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
    PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
    LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
    LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
};

function accessError(access) {
    return codedError(403, access.reason in ACCESS_MESSAGES ? access.reason : 'FORBIDDEN', ACCESS_MESSAGES[access.reason] || 'ต้องลงทะเบียนหลักสูตรนี้ก่อน');
}

function packageIncomplete() {
    return codedError(409, 'SECTION_COMPLETES_BY_PACKAGE', 'บทเรียนนี้ผ่านได้ด้วยการเรียนบทเรียนแบบหน้าให้ครบตามเงื่อนไข');
}

async function packageBeacon({ userId, section, enrollment }) {
    const progress = await prisma.lessonProgress.findUnique({
        where: { userId_packageId: { userId, packageId: section.lessonPackageId } },
        select: { completed: true },
    });
    if (!progress?.completed) return packageIncomplete();

    // Repair a missing projection for learners beyond the authoring backfill cap.
    // Use the same projection as the package's progress/answer routes.
    const projection = await completePackageSection({ userId, packageId: section.lessonPackageId, enrollment });
    const completedSection = await prisma.learningProgress.findUnique({
        where: {
            enrollmentId_sectionId: { enrollmentId: enrollment.id, sectionId: section.id },
            status: 'completed',
            sections: { isActive: true, lessonPackageId: section.lessonPackageId, sectionType: { not: 'quiz' } },
        },
        select: { watchedSeconds: true, trackedDurationSec: true },
    });
    if (!completedSection) return packageIncomplete();

    let course = projection?.course;
    if (!course) {
        // The shared projector deliberately returns null for an already
        // completed enrolment whose section rows already exist.
        const access = await findSectionEnrollment({ userId, courseId: section.courseId });
        if (!access.allowed) return accessError(access);
        if (String(access.enrollment.id) !== String(enrollment.id) || access.enrollment.status !== 'completed') return packageIncomplete();
        course = { progressPercent: 100, completed: true, certificate: null };
    }
    return NextResponse.json({
        section: {
            id: Number(section.id),
            kind: 'package',
            completed: true,
            progressPercent: 100,
            watchedSeconds: Number(completedSection.watchedSeconds || 0),
            durationSec: completedSection.trackedDurationSec ?? null,
        },
        course,
    });
}

function invalid(message, field) {
    return codedError(400, 'INVALID_PROGRESS', message, field);
}

/** Strict beacon body: numbers are JSON numbers, `ended` a boolean, nothing else. */
function parseBeacon(body) {
    for (const key of Object.keys(body)) if (!BODY_KEYS.has(key)) return { error: invalid('ส่งข้อมูลที่ไม่รองรับมาด้วย', key) };
    if (typeof body.watchedDelta !== 'number' || !Number.isFinite(body.watchedDelta) || body.watchedDelta < 0 || body.watchedDelta > 3600) {
        return { error: invalid('watchedDelta ต้องเป็นตัวเลข 0–3600 วินาที', 'watchedDelta') };
    }
    for (const [key, max] of [['positionSec', 6 * 3600], ['durationSec', 6 * 3600], ['percent', 100]]) {
        if (body[key] === undefined || body[key] === null) continue;
        if (typeof body[key] !== 'number' || !Number.isFinite(body[key]) || body[key] < 0 || body[key] > max) return { error: invalid(`${key} ไม่ถูกต้อง`, key) };
    }
    if (body.ended !== undefined && typeof body.ended !== 'boolean') return { error: invalid('ended ต้องเป็น true/false', 'ended') };
    return {
        input: {
            watchedDelta: body.watchedDelta,
            positionSec: body.positionSec ?? null,
            percent: body.percent ?? null,
            durationSec: body.durationSec ?? null,
            ended: body.ended === true,
        },
    };
}

/**
 * POST /api/learning/sections/:sectionId/progress
 * { watchedDelta, positionSec?, percent?, durationSec?, ended? }
 * The learner's legacy-section beacon. The server credits time and decides
 * section and course completion; see docs/specs/phase2-learner.md.
 */
export async function POST(request, { params }) {
    try {
        const { session, response } = await requireSession(request);
        if (response) return response;
        const rate = takeRateLimitToken({ key: `section-progress:${session.uid}`, ...BEACON_RATE });
        if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'บันทึกความคืบหน้าบ่อยเกินไป กรุณารอสักครู่', null, { 'Retry-After': String(rate.retryAfterSeconds) });

        const rawId = String((await params)?.sectionId || '');
        if (!/^\d{1,15}$/.test(rawId) || Number(rawId) < 1) return codedError(404, 'SECTION_NOT_FOUND', 'ไม่พบบทเรียนนี้');
        const parsed = await readJsonBody(request);
        if (parsed.response) return parsed.response.status === 413 ? parsed.response : invalid('รูปแบบข้อมูลไม่ถูกต้อง');
        const beacon = parseBeacon(parsed.data);
        if (beacon.error) return beacon.error;

        const section = await prisma.section.findUnique({
            where: { id: Number(rawId) },
            select: {
                id: true, courseId: true, sectionType: true, isActive: true, lessonPackageId: true, bookId: true,
                book: { select: { pageCount: true } },
                asset: { select: { assetType: true, metadataJson: true } },
                course: { select: { id: true, mediaCourseId: true } },
            },
        });
        if (!section || !section.isActive) return codedError(404, 'SECTION_NOT_FOUND', 'ไม่พบบทเรียนนี้');
        const kind = sectionKind(section);
        // Book and package sections in media-bound courses have their own completion
        // rules; every other section of such a course follows the player.
        if (section.course?.mediaCourseId && kind !== 'book' && kind !== 'package') return codedError(409, 'USE_MEDIA_PROGRESS', 'คอร์สนี้บันทึกความคืบหน้าผ่านเครื่องเล่นสื่อ');
        if (kind === 'quiz') return codedError(409, 'SECTION_COMPLETES_BY_QUIZ', 'บทเรียนนี้ผ่านได้ด้วยการทำแบบทดสอบ');
        if (kind === 'xapi') return codedError(409, 'SECTION_TRACKED_BY_XAPI', 'บทเรียนนี้บันทึกผลผ่านระบบ TinCan');

        const access = await findSectionEnrollment({ userId: session.uid, courseId: section.courseId });
        if (!access.allowed) {
            return accessError(access);
        }
        if (kind === 'package') return await packageBeacon({ userId: session.uid, section, enrollment: access.enrollment });

        let book = null;
        if (kind === 'book') {
            const progress = await prisma.bookProgress.findUnique({ where: { userId_bookId: { userId: session.uid, bookId: section.bookId } }, select: { lastPage: true } });
            const pageCount = Number(section.book?.pageCount || 0);
            book = { pageCount, lastPageReached: pageCount > 0 && Number(progress?.lastPage || 0) >= pageCount };
        }
        const result = await applySectionBeacon({ enrollment: access.enrollment, section, kind, input: beacon.input, book });
        // Course progress/completion always comes from learning_progress (idempotent).
        const course = await recomputeLegacyCourse({ enrollment: access.enrollment, courseId: section.courseId, userId: session.uid });
        return NextResponse.json({
            section: {
                id: Number(section.id),
                kind,
                completed: result.completed,
                progressPercent: result.progressPercent,
                watchedSeconds: result.watchedSeconds,
                durationSec: result.trackedDurationSec,
            },
            course: {
                progressPercent: course.progressPercent,
                completed: course.completed,
                certificate: course.certificate,
            },
        });
    } catch (error) {
        const unavailable = progressUnavailableResponse(error, 'learning/sections/progress');
        if (unavailable) return unavailable;
        if (isProgressContentionError(error)) return codedError(409, 'PROGRESS_BUSY', PROGRESS_BUSY_MESSAGE);
        if (error?.isQuestionBankError && Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
            return codedError(error.status, error.code, error.message);
        }
        console.error('[learning/sections/progress] failed', error?.code || error?.name || 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
