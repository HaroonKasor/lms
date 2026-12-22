import { NextResponse } from 'next/server';
import { payloadTooLargeResponse } from '@/lib/server/request-validation';
import prisma from '@/lib/prisma';
import { noteError } from '@/lib/notes/errors';
import { parseBody, parsePositiveId, parsePosition, serializeNote, NOTE_SELECT, findOwnedNote, internalError, learnerSession, readJson, writeRateLimit } from '@/lib/notes/service';

export async function PATCH(request, { params }) {
    const auth = await learnerSession(request);
    if (auth.response) return auth.response;
    const limited = writeRateLimit(auth.session);
    if (limited) return limited;
    const noteId = parsePositiveId((await params).id);
    if (noteId === null) return noteError(400, 'INVALID_ID', 'id');
    const parsed = await readJson(request);
    if (parsed.tooLarge) return payloadTooLargeResponse();
    if (parsed.error) return noteError(400, 'INVALID_JSON');
    const data = parsed.data;
    const hasBody = Object.prototype.hasOwnProperty.call(data, 'body');
    const hasPosition = Object.prototype.hasOwnProperty.call(data, 'positionSeconds');
    if (!hasBody && !hasPosition) return noteError(400, 'INVALID_UPDATE');
    const update = {};
    if (hasBody) {
        const body = parseBody(data.body);
        if (body.error) return noteError(400, 'INVALID_BODY', 'body');
        update.body = body.value;
    }
    if (hasPosition) {
        const position = parsePosition(data.positionSeconds);
        if (position.error) return noteError(400, 'INVALID_POSITION', 'positionSeconds');
        update.positionSeconds = position.value;
    }
    try {
        const existing = await findOwnedNote(BigInt(auth.session.uid), noteId);
        if (!existing) return noteError(404, 'NOT_FOUND');
        const note = await prisma.learnerNote.update({ where: { id: noteId }, data: update, select: NOTE_SELECT });
        return NextResponse.json({ item: serializeNote(note) });
    } catch (error) {
        return internalError(error);
    }
}

export async function DELETE(request, { params }) {
    const auth = await learnerSession(request);
    if (auth.response) return auth.response;
    const limited = writeRateLimit(auth.session);
    if (limited) return limited;
    const noteId = parsePositiveId((await params).id);
    if (noteId === null) return noteError(400, 'INVALID_ID', 'id');
    try {
        const existing = await prisma.learnerNote.findFirst({
            where: { id: noteId, userId: BigInt(auth.session.uid), deletedAt: null },
            select: { id: true },
        });
        if (!existing) return noteError(404, 'NOT_FOUND');
        await prisma.learnerNote.update({ where: { id: noteId }, data: { deletedAt: new Date() }, select: { id: true } });
        return new NextResponse(null, { status: 204 });
    } catch (error) {
        return internalError(error);
    }
}
