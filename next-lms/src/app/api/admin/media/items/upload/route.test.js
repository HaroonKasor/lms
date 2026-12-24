/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { mediaCategory: { findUnique: jest.fn() }, learningAsset: { create: jest.fn() }, $transaction: jest.fn() } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, organizationId: 1, isAdmin: true }, response: null })) }));
jest.mock('@/lib/media/service', () => ({ createMediaItem: jest.fn() }));
jest.mock('@/lib/media/storage', () => ({ writeMp4Upload: jest.fn(), removeStoredMediaFile: jest.fn() }));

import prisma from '@/lib/prisma';
import { createMediaItem } from '@/lib/media/service';
import { removeStoredMediaFile, writeMp4Upload } from '@/lib/media/storage';
import { POST } from './route';
const tx = { learningAsset: { create: jest.fn() } };

function request(category) {
    return new Request('http://localhost/api/admin/media/items/upload', {
        method: 'POST', headers: { 'x-media-title': 'video', ...(category === undefined ? {} : { 'x-media-category-id': category }) }, body: new Uint8Array([0]), duplex: 'half',
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    tx.learningAsset.create.mockImplementation(async ({ data }) => ({ id: 1, ...data }));
    prisma.$transaction.mockImplementation(async (callback) => callback(tx));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    writeMp4Upload.mockResolvedValue({ filePath: 'file.mp4', mimeType: 'video/mp4', sizeBytes: 1, durationSec: null });
    createMediaItem.mockResolvedValue({ id: 9, type: "MP4", filePath: "private.mp4", createdById: 7 });
});

afterEach(() => jest.restoreAllMocks());

test.each(['1.5', 'abc'])('rejects malformed category %p before opening storage', async (category) => {
    const response = await POST(request(category));
    expect(response.status).toBe(400); expect((await response.json()).error.code).toBe('INVALID_CATEGORY_ID');
    expect(writeMp4Upload).not.toHaveBeenCalled();
});

test('rejects an unknown category before opening storage', async () => {
    prisma.mediaCategory.findUnique.mockResolvedValue(null);
    const response = await POST(request('8'));
    expect(response.status).toBe(404); expect((await response.json()).error.code).toBe('CATEGORY_NOT_FOUND');
    expect(writeMp4Upload).not.toHaveBeenCalled();
});

test('returns the asset ID without the server path and audits a successful upload', async () => {
    const response = await POST(request());
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: 9, type: 'MP4' });
    expect(createMediaItem).toHaveBeenCalledWith(expect.any(Object), tx);
    expect(tx.learningAsset.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
            metadataJson: expect.objectContaining({ action: 'CREATE', entity: 'MEDIA_ITEM', entityId: 9 }),
        }),
    }));
    expect(prisma.learningAsset.create).not.toHaveBeenCalled();
});

test('cleans up the media file if audit failure rolls back the create', async () => {
    tx.learningAsset.create.mockRejectedValueOnce(new Error('audit unavailable'));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(removeStoredMediaFile).toHaveBeenCalledWith('file.mp4');
});

test('cleans up a written file when the later media create fails', async () => {
    prisma.mediaCategory.findUnique.mockResolvedValue({ id: 8 });
    createMediaItem.mockRejectedValue(new Error('db failure'));
    const response = await POST(request('8'));
    expect(response.status).toBe(500);
    expect(removeStoredMediaFile).toHaveBeenCalledWith('file.mp4');
});

test('a failed commit leaves no success audit row and removes the uploaded file', async () => {
    const committed = [];
    prisma.learningAsset.create.mockImplementationOnce(async ({ data }) => {
        committed.push(data);
        return { id: 1, ...data };
    });
    const staged = [];
    tx.learningAsset.create.mockImplementationOnce(async ({ data }) => {
        staged.push(data);
        return { id: 1, ...data };
    });
    prisma.$transaction.mockImplementationOnce(async (callback) => {
        await callback(tx);
        throw new Error('commit failed');
    });

    expect((await POST(request())).status).toBe(500);
    expect(staged).toHaveLength(1);
    expect(committed).toEqual([]);
    expect(removeStoredMediaFile).toHaveBeenCalledWith('file.mp4');
});
