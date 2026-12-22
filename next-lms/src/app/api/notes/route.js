import { NextResponse } from 'next/server';
import { payloadTooLargeResponse } from '@/lib/server/request-validation';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { noteError } from '@/lib/notes/errors';
import {
    NOTE_SELECT,
    groupNotes,
    internalError,
    learnerSession,
    parseBody,
    parseBodyId,
    parsePositiveId,
    parsePosition,
    readJson,
    serializeNote,
    validateNoteReferences,
    writeRateLimit,
} from '@/lib/notes/service';

export async function GET(request) {
    const auth = await learnerSession(request);
    if (auth.response) return auth.response;
    try {
        const params = new URL(request.url).searchParams;
        const courseRaw = params.get('courseId');
        const courseId = courseRaw === null ? null : parsePositiveId(courseRaw);
        if (courseRaw !== null && courseId === null) return noteError(400, 'INVALID_ID', 'courseId');
        const qRaw = params.get('q');
        const q = qRaw === null ? null : qRaw.trim();
        if (q !== null && (q.length < 2 || q.length > 100)) return noteError(400, 'INVALID_QUERY', 'q');
        const page = Number(params.get('page') || 1);
        const pageSize = Number(params.get('pageSize') || 20);
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
            return noteError(400, 'INVALID_PAGINATION', pageSize > 50 ? 'pageSize' : 'page');
        }
        const where = {
            userId: BigInt(auth.session.uid),
            deletedAt: null,
            ...(courseId === null ? {} : { courseId }),
        };
        const allNotes = q === null
            ? null
            : await prisma.learnerNote.findMany({ where, orderBy: { updatedAt: 'desc' }, select: NOTE_SELECT });
        const matchingNotes = allNotes ? allNotes.filter((note) => note.body.includes(q)) : null;
        const [notes, total] = matchingNotes
            ? [matchingNotes.slice((page - 1) * pageSize, page * pageSize), matchingNotes.length]
            : await Promise.all([
                prisma.learnerNote.findMany({
                    where,
                    orderBy: { updatedAt: 'desc' },
                    skip: (page - 1) * pageSize,
                    take: pageSize,
                    select: NOTE_SELECT,
                }),
                prisma.learnerNote.count({ where }),
            ]);
        const allForGroups = await prisma.learnerNote.findMany({
            where,
            select: { courseId: true, course: { select: { title: true } } },
        });
        return NextResponse.json({
            items: notes.map(serializeNote),
            page,
            pageSize,
            total,
            groups: groupNotes(allForGroups),
        });
    } catch (error) {
        return internalError(error);
    }
}

export async function POST(request) {
    const auth = await learnerSession(request);
    if (auth.response) return auth.response;
    const limited = writeRateLimit(auth.session);
    if (limited) return limited;
    const parsed = await readJson(request);
    if (parsed.tooLarge) return payloadTooLargeResponse();
    if (parsed.error) return noteError(400, 'INVALID_JSON');
    const data = parsed.data;
    const courseId = parseBodyId(data.courseId);
    if (courseId === null) return noteError(400, 'INVALID_ID', 'courseId');
    const body = parseBody(data.body);
    if (body.error) return noteError(400, 'INVALID_BODY', 'body');
    const position = parsePosition(data.positionSeconds === undefined ? null : data.positionSeconds);
    if (position.error) return noteError(400, 'INVALID_POSITION', 'positionSeconds');
    const sectionId = data.sectionId === undefined ? undefined : (data.sectionId === null ? null : parseBodyId(data.sectionId));
    if (data.sectionId !== undefined && data.sectionId !== null && sectionId === null) return noteError(400, 'INVALID_ID', 'sectionId');
    const mediaItemId = data.mediaItemId === undefined ? undefined : (data.mediaItemId === null ? null : parseBodyId(data.mediaItemId));
    if (data.mediaItemId !== undefined && data.mediaItemId !== null && mediaItemId === null) return noteError(400, 'INVALID_ID', 'mediaItemId');
    try {
        const enrolled = await prisma.enrollment.findFirst({
            where: { userId: BigInt(auth.session.uid), courseId, status: { in: ['enrolled', 'in_progress', 'completed'] } },
            select: { id: true },
        });
        if (!enrolled) return noteError(403, 'NOT_ENROLLED');
        const invalidReference = await validateNoteReferences(courseId, sectionId, mediaItemId);
        if (invalidReference) return noteError(400, invalidReference, invalidReference === 'INVALID_SECTION' ? 'sectionId' : 'mediaItemId');
        const note = await prisma.learnerNote.create({
            data: {
                userId: BigInt(auth.session.uid),
                courseId,
                sectionId: sectionId ?? null,
                mediaItemId: mediaItemId ?? null,
                positionSeconds: position.value,
                body: body.value,
            },
            select: NOTE_SELECT,
        });
        return NextResponse.json({ item: serializeNote(note) }, { status: 201 });
    } catch (error) {
        return internalError(error);
    }
}

