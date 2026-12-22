import prisma from '@/lib/prisma';
import { isBodyTooLarge, readJsonCapped } from '@/lib/server/request-validation';
import { requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { noteError } from './errors';

const WRITE_LIMIT = { windowMs: 60 * 1000, maxAttempts: 60 };

export async function learnerSession(request) {
    const result = await requireSession(request);
    if (result.response) return { response: noteError(401, 'UNAUTHORIZED') };
    if (String(result.session?.role || '').toLowerCase() !== 'learner') {
        return { response: noteError(403, 'FORBIDDEN') };
    }
    return { session: result.session };
}

export function writeRateLimit(session) {
    const rate = takeRateLimitToken({ key: `notes:${session.uid}`, ...WRITE_LIMIT });
    return rate.allowed ? null : noteError(429, 'RATE_LIMITED', null, { 'Retry-After': String(rate.retryAfterSeconds) });
}

export async function readJson(request) {
    try {
        const data = await readJsonCapped(request);
        return data && !Array.isArray(data) && typeof data === 'object' ? { data } : { error: true };
    } catch (error) {
        return { error: true, tooLarge: isBodyTooLarge(error) };
    }
}

export function internalError(error) {
    console.error('[notes]', error instanceof Error ? error.message : 'unknown error');
    return noteError(500, 'INTERNAL_ERROR');
}

export const NOTE_SELECT = {
    id: true,
    courseId: true,
    sectionId: true,
    mediaItemId: true,
    positionSeconds: true,
    body: true,
    createdAt: true,
    updatedAt: true,
    course: { select: { title: true } },
    section: { select: { title: true } },
};

export function serializeNote(note) {
    return {
        id: Number(note.id),
        courseId: Number(note.courseId),
        courseTitle: note.course?.title || '',
        sectionId: note.sectionId === null ? null : Number(note.sectionId),
        sectionTitle: note.section?.title || null,
        mediaItemId: note.mediaItemId === null || note.mediaItemId === undefined ? null : Number(note.mediaItemId),
        positionSeconds: note.positionSeconds,
        body: note.body,
        createdAt: note.createdAt.toISOString(),
        updatedAt: note.updatedAt.toISOString(),
    };
}

export function parsePositiveId(value) {
    if (!/^[1-9]\d*$/.test(String(value))) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? BigInt(parsed) : null;
}

export function parseBodyId(value) {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return BigInt(value);
}

export function parsePosition(value) {
    if (value === null) return { value: null };
    if (!Number.isInteger(value) || value < 0 || value > 86400) return { error: true };
    return { value };
}

export function parseBody(value) {
    if (typeof value !== 'string') return { error: true };
    const body = value.trim();
    if (body.length < 1 || body.length > 5000) return { error: true };
    return { value: body };
}

export async function findOwnedNote(userId, noteId) {
    return prisma.learnerNote.findFirst({
        where: { id: noteId, userId, deletedAt: null },
        select: NOTE_SELECT,
    });
}

export async function validateNoteReferences(courseId, sectionId, mediaItemId) {
    if (sectionId !== undefined && sectionId !== null) {
        const section = await prisma.section.findFirst({
            where: { id: sectionId, courseId },
            select: { id: true },
        });
        if (!section) return 'INVALID_SECTION';
    }
    if (mediaItemId !== undefined && mediaItemId !== null) {
        const media = await prisma.mediaCourseItem.findFirst({
            where: {
                mediaItemId,
                mediaCourse: { course: { id: courseId } },
            },
            select: { id: true },
        });
        if (!media) return 'INVALID_MEDIA_ITEM';
    }
    return null;
}

export function groupNotes(notes) {
    const groups = new Map();
    for (const note of notes) {
        const courseId = Number(note.courseId);
        const existing = groups.get(courseId);
        if (existing) existing.count += 1;
        else groups.set(courseId, { courseId, courseTitle: note.course?.title || '', count: 1 });
    }
    return [...groups.values()];
}
