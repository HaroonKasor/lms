/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        mediaCategory: { create: jest.fn(), update: jest.fn(), delete: jest.fn() },
        mediaItem: { findUnique: jest.fn(), count: jest.fn(), update: jest.fn() },
        mediaCourse: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
        course: { findFirst: jest.fn() },
        transcript: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
        $transaction: jest.fn(),
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/media/service', () => ({ deleteMediaItem: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { deleteMediaItem as deleteItemInDb } from '@/lib/media/service';
import { POST as createCategory } from './categories/route';
import { PUT as updateCategory, DELETE as deleteCategory } from './categories/[id]/route';
import { POST as reorderCategories } from './categories/reorder/route';
import { GET as getItem, PUT as updateItem, DELETE as deleteItem } from './items/[id]/route';
import { POST as toggleItem } from './items/[id]/toggle/route';
import { POST as createCourse } from './courses/route';
import { GET as getCourse, PUT as updateCourse, DELETE as deleteCourse } from './courses/[id]/route';
import { GET as listTranscripts } from './transcripts/route';
import { GET as getTranscript, PUT as updateTranscript } from './transcripts/[id]/route';
import { POST as retryTranscript } from './transcripts/[id]/retry/route';

const tx = {
    mediaCategory: { create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    mediaCourse: { create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    mediaItem: { update: jest.fn() },
    transcript: { update: jest.fn() },
};
const params = { params: Promise.resolve({ id: '3' }) };
const request = (method, body) => new Request('http://localhost/api/admin/media/test', {
    method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
});

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 7, organizationId: 1, isAdmin: true }, response: null });
    const item = { id: 3, title: 'Media', createdById: 7 };
    prisma.mediaItem.findUnique.mockResolvedValue(item);
    prisma.mediaItem.update.mockResolvedValue({ id: 3 });
    prisma.mediaItem.count.mockResolvedValue(0);
    prisma.mediaCategory.create.mockResolvedValue({ id: 3 });
    for (const model of Object.values(tx)) {
        for (const mutate of Object.values(model)) mutate.mockResolvedValue({ id: 3 });
    }
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    prisma.mediaCategory.update.mockResolvedValue({ id: 3 });
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...item, items: [] });
    prisma.mediaCourse.create.mockResolvedValue({ id: 3 });
    prisma.mediaCourse.update.mockResolvedValue({ id: 3 });
    prisma.course.findFirst.mockResolvedValue(null);
    prisma.transcript.findUnique.mockResolvedValue({ id: 3, status: 'FAILED', attempts: 1, mediaItem: item });
    prisma.transcript.findMany.mockResolvedValue([]);
    prisma.transcript.update.mockResolvedValue({ id: 3 });
});

test.each([
    [createCategory, 'POST', { name: 'Category' }, 'CREATE', 'MEDIA_CATEGORY'],
    [updateCategory, 'PUT', { name: 'Category' }, 'UPDATE', 'MEDIA_CATEGORY'],
    [deleteCategory, 'DELETE', undefined, 'DELETE', 'MEDIA_CATEGORY'],
    [reorderCategories, 'POST', { ids: [3] }, 'UPDATE', 'MEDIA_CATEGORY'],
    [updateItem, 'PUT', { title: 'Media' }, 'UPDATE', 'MEDIA_ITEM'],
    [toggleItem, 'POST', { active: false }, 'DISABLE', 'MEDIA_ITEM'],
    [deleteItem, 'DELETE', undefined, 'DELETE', 'MEDIA_ITEM'],
    [createCourse, 'POST', { title: 'Course' }, 'CREATE', 'MEDIA_COURSE'],
    [updateCourse, 'PUT', { title: 'Course' }, 'UPDATE', 'MEDIA_COURSE'],
    [deleteCourse, 'DELETE', undefined, 'DELETE', 'MEDIA_COURSE'],
    [updateTranscript, 'PUT', { segments: [{ start: 0, end: 1, text: 'Hello' }] }, 'UPDATE', 'TRANSCRIPT'],
    [retryTranscript, 'POST', undefined, 'UPDATE', 'TRANSCRIPT'],
])('logs successful %s mutation', async (handler, method, body, action, entity) => {
    const response = await handler(request(method, body), params);
    expect([200, 201]).toContain(response.status);
    const audit = expect.objectContaining({ organizationId: 1, actorUserId: 7, action, entity });
    expect(writeAdminAudit).toHaveBeenCalledWith(audit, tx);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.mediaCategory.update).not.toHaveBeenCalled();
    expect(prisma.mediaCategory.delete).not.toHaveBeenCalled();
    expect(prisma.mediaItem.update).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.create).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.update).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.delete).not.toHaveBeenCalled();
    expect(prisma.transcript.update).not.toHaveBeenCalled();
    if (handler === deleteItem) expect(deleteItemInDb).toHaveBeenCalledWith(3, tx);
});

test('item detail returns an ID without storage or owner details', async () => {
    const response = await getItem(request('GET'), params);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.id).toBe(3);
    expect(result).not.toHaveProperty('createdById');
    expect(prisma.mediaItem.findUnique.mock.calls[0][0].select).not.toHaveProperty('filePath');
});

test('course detail and transcript endpoints select safe nested media fields', async () => {
    expect((await getCourse(request('GET'), params)).status).toBe(200);
    expect(prisma.mediaCourse.findUnique.mock.calls[0][0].include.items.select.mediaItem.select).not.toHaveProperty('filePath');
    expect((await listTranscripts(request('GET'))).status).toBe(200);
    expect(prisma.transcript.findMany.mock.calls[0][0].select).not.toHaveProperty('lastError');
    const response = await getTranscript(request('GET'), params);
    expect(response.status).toBe(200);
    expect(prisma.transcript.findUnique.mock.calls[0][0].select).not.toHaveProperty('lastError');
    expect(prisma.transcript.findUnique.mock.calls[0][0].select.mediaItem.select).not.toHaveProperty('filePath');
    expect((await response.json()).mediaItem).toEqual({ id: 3, title: 'Media' });
});

test('denied item update has no audit or write', async () => {
    requireSession.mockResolvedValue({ session: { uid: 8, role: 'instructor', isAdmin: false }, response: null });
    expect((await updateItem(request('PUT', { title: 'Other' }), params)).status).toBe(403);
    expect(prisma.mediaItem.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});


test.each(['1e3', '-3', '1.5', '9007199254740993'])('rejects an invalid media item ID %p', async (id) => {
    const response = await getItem(request('GET'), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(400);
    expect(prisma.mediaItem.findUnique).not.toHaveBeenCalled();
});

test.each([{ categoryId: -1 }, { categoryId: true }, { availableFrom: 'invalid' }, { active: 'false' }, { title: 123 }, { durationSec: -1 }, { description: [] }])('rejects malformed item fields %p before an update', async (fields) => {
    const response = await updateItem(request('PUT', { title: 'Media', ...fields }), params);
    expect(response.status).toBe(400);
    expect(prisma.mediaItem.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});


test.each([{ name: 123 }, { name: 'Category', sortOrder: 1.5 }, { name: 'Category', sortOrder: -1 }])('rejects malformed category fields %p', async (body) => {
    expect((await createCategory(request('POST', body), params)).status).toBe(400);
    expect(prisma.mediaCategory.create).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('category creation does not commit when the audit write fails', async () => {
    const commit = jest.fn();
    prisma.$transaction.mockImplementationOnce(async (work) => {
        const result = await work(tx);
        commit(result);
        return result;
    });
    writeAdminAudit.mockRejectedValueOnce(new Error('audit unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        expect((await createCategory(request('POST', { name: 'Category' }))).status).toBe(500);
        expect(tx.mediaCategory.create).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'Category', sortOrder: 0 } }));
        expect(prisma.mediaCategory.create).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
    } finally {
        log.mockRestore();
    }
});

test.each([
    [updateCategory, 'PUT', { name: 'Category' }],
    [deleteCategory, 'DELETE', undefined],
    [reorderCategories, 'POST', { ids: [3] }],
    [updateItem, 'PUT', { title: 'Media' }],
    [deleteItem, 'DELETE', undefined],
    [toggleItem, 'POST', { active: false }],
    [createCourse, 'POST', { title: 'Course' }],
    [updateCourse, 'PUT', { title: 'Course' }],
    [deleteCourse, 'DELETE', undefined],
    [updateTranscript, 'PUT', { segments: [{ start: 0, end: 1, text: 'Hello' }] }],
    [retryTranscript, 'POST', undefined],
])('rolls back %s when writing its audit fails', async (handler, method, body) => {
    const commit = jest.fn();
    prisma.$transaction.mockImplementationOnce(async (work) => {
        await work(tx);
        commit();
    });
    writeAdminAudit.mockRejectedValueOnce(new Error('audit unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        expect((await handler(request(method, body), params)).status).toBe(500);
        expect(commit).not.toHaveBeenCalled();
        expect(writeAdminAudit).toHaveBeenCalledTimes(1);
    } finally {
        log.mockRestore();
    }
});
