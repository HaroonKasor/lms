// Server-only data for /courses/[id]/play. Never import this file from a
// client component.
//
// Reads through the documented route handlers, called in-process with the
// viewer's cookie (same pattern as course-detail/data.js):
//   GET /api/courses/[id]                 → title + mediaCourseId (via loadCourse)
//   GET /api/enrollments?courseId=[id]    → the viewer's enrolment in THIS course
//   GET /api/media-courses/[mid]/player   → clips, progress, seek policy, transcript
//   GET /api/courses/[id]/companions      → lesson packages + books (./companions.js)
//
// The player payload is reduced to an explicit allow-list before it reaches
// the browser: the raw API row also carries storage paths, author ids and the
// transcript worker's last error, none of which the learner needs.

import { cookies, headers } from 'next/headers';
import { NextRequest } from 'next/server';
import { getCookieStoreSession } from '@/lib/server/auth';
import { loadCourse } from '@/components/course-detail/data';
import { GET as getPlayerRoute } from '@/app/api/media-courses/[id]/player/route';
import { GET as getEnrollmentsRoute } from '@/app/api/enrollments/route';
import { normalizeSegments } from './transcript';
import { loadCompanions } from './companions';

const ORIGIN = 'http://player.internal';
// GET /api/enrollments answers in the legacy vocabulary (resolveLegacyStatus):
// APPROVED / LEARNING / COMPLETED may learn; PENDING (awaiting approval),
// FAILED (dropped) and CANCELLED may not. The DB names are accepted too.
const ACTIVE_ENROLMENT = new Set(['approved', 'learning', 'completed', 'enrolled', 'in_progress']);
const TRANSCRIPT_STATUS = new Set(['QUEUED', 'PROCESSING', 'DONE', 'FAILED', 'UNAVAILABLE']);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** 403 codes that mean "enrolled, but not playable now" (docs/specs/phase3-player.md). */
export const BLOCKED_CODES = new Set(['PENDING_APPROVAL', 'LEARN_WINDOW_NOT_STARTED', 'LEARN_WINDOW_EXPIRED']);
// Posters must be our own files: a same-origin path, never a URL or protocol-relative path.
const POSTER_PATH = /^\/(?!\/)[A-Za-z0-9._~\-/]{1,300}$/;

function posterUrl(value) {
    const path = String(value || '');
    return POSTER_PATH.test(path) && !path.includes('..') ? path : null;
}

export async function cookieHeader() {
    try {
        return (await headers()).get('cookie') || '';
    } catch {
        return '';
    }
}

export function internalRequest(path, cookie) {
    return new NextRequest(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });
}

export async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function positiveInt(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function finitePositive(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/** One player API item → the fields the player renders. */
export function sanitizeItem(entry) {
    const media = entry?.mediaItem || {};
    let type = 'UNSUPPORTED';
    if (media.type === 'MP4') type = 'MP4';
    else if (media.type === 'YOUTUBE' && YOUTUBE_ID.test(String(media.youtubeId || ''))) type = 'YOUTUBE';
    const status = TRANSCRIPT_STATUS.has(entry?.transcript?.status) ? entry.transcript.status : 'UNAVAILABLE';
    return {
        key: positiveInt(entry?.id),
        mediaItemId: positiveInt(media.id),
        title: String(media.title || '').slice(0, 200),
        type,
        youtubeId: type === 'YOUTUBE' ? media.youtubeId : null,
        durationSec: finitePositive(media.durationSec),
        posterUrl: posterUrl(media.thumbnailPath),
        maxPositionSec: Math.max(0, Number(entry?.progress?.maxPositionSec) || 0),
        completed: Boolean(entry?.progress?.completed),
        transcript: {
            status,
            segments: status === 'DONE' ? normalizeSegments(entry?.transcript?.segments) : [],
        },
    };
}

/** Whole player payload → { noSkip, items, resume } (ids validated, unknown fields dropped). */
export function sanitizePlayer(body) {
    const items = (Array.isArray(body?.items) ? body.items : [])
        .map(sanitizeItem)
        .filter((item) => item.key && item.mediaItemId);
    const resumeKey = positiveInt(body?.resume?.mediaCourseItemId);
    return {
        noSkip: body?.noSkip === true || body?.seekPolicy === 'NO_SKIP_UNWATCHED',
        items,
        resume: resumeKey && items.some((item) => item.key === resumeKey)
            ? { key: resumeKey, positionSec: Math.max(0, Number(body.resume.positionSec) || 0) }
            : null,
    };
}

/** The viewer's enrolment row for this course (legacy status), or null; throws on failure. */
export async function readEnrolment(courseId, cookie) {
    const response = await getEnrollmentsRoute(internalRequest(`/api/enrollments?courseId=${courseId}`, cookie));
    if (response.status === 401) return { status: 'unauthenticated' };
    if (response.status === 403) return { status: 'ok', row: null };
    if (!response.ok) return { status: 'error' };
    const list = await readJson(response);
    const row = Array.isArray(list) ? list.find((item) => Number(item?.courseId) === courseId) : null;
    return { status: 'ok', row: row || null };
}

export function isActiveEnrolment(row) {
    return Boolean(row) && ACTIVE_ENROLMENT.has(String(row.status || '').trim().toLowerCase());
}

/**
 * Everything the play page needs, or why it cannot render:
 *   { status: 'ok', course, player } | 'unauthenticated' | 'notFound' |
 *   'notMedia' | 'notEnrolled' | 'notAvailable' | 'error'
 */
export async function loadPlayerPage(courseId) {
    let session = null;
    try {
        session = await getCookieStoreSession(await cookies());
    } catch (error) {
        console.error('[player] session lookup failed', { name: error?.name, code: error?.code });
        return { status: 'error' };
    }
    if (!session?.uid) return { status: 'unauthenticated' };

    const courseResult = await loadCourse(courseId);
    if (courseResult.status === 'notFound') return { status: 'notFound' };
    if (courseResult.status !== 'ok') return { status: 'error' };
    const course = courseResult.course;
    const mediaCourseId = positiveInt(course.mediaCourseId);
    if (!mediaCourseId) return { status: 'notMedia' };

    const cookie = await cookieHeader();
    try {
        // ?courseId= makes the API check the enrolment in THIS course (and its
        // learning window); admins and instructors preview, as the API allows.
        const response = await getPlayerRoute(
            internalRequest(`/api/media-courses/${mediaCourseId}/player?courseId=${courseId}`, cookie),
            { params: Promise.resolve({ id: String(mediaCourseId) }) },
        );
        if (response.status === 401) return { status: 'unauthenticated' };
        if (response.status === 404) return { status: 'notFound' };
        if (response.status === 403) {
            const body = await readJson(response);
            const code = body?.error?.code;
            if (code === 'NOT_AVAILABLE') return { status: 'notAvailable' };
            // Enrolled, but not playable right now: say why, in the backend's words.
            if (BLOCKED_CODES.has(code)) {
                return {
                    status: 'blocked',
                    code,
                    message: typeof body?.error?.message === 'string' ? body.error.message.slice(0, 300) : null,
                    course: { id: Number(course.id), title: String(course.title || ''), mediaCourseId },
                };
            }
            return { status: 'notEnrolled' };
        }
        if (!response.ok) return { status: 'error' };
        const body = await readJson(response);
        if (!body) return { status: 'error' };
        return {
            status: 'ok',
            course: { id: Number(course.id), title: String(course.title || ''), mediaCourseId },
            player: sanitizePlayer(body),
            // Lesson packages and companion books of the course (Figma L9.1 / L9.3),
            // through GET /api/courses/:id/companions with the viewer's cookie.
            companions: await loadCompanions(Number(course.id), cookie),
        };
    } catch (error) {
        console.error('[player] load failed', { courseId, name: error?.name, code: error?.code });
        return { status: 'error' };
    }
}
