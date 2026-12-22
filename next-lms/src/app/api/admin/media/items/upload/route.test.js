/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { mediaCategory: { findUnique: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7, organizationId: 1, isAdmin: true }, response: null })) }));
jest.mock('@/lib/media/service', () => ({ createMediaItem: jest.fn() }));
jest.mock('@/lib/media/storage', () => ({ writeMp4Upload: jest.fn(), removeStoredMediaFile: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { createMediaItem } from '@/lib/media/service';
import { removeStoredMediaFile, writeMp4Upload } from '@/lib/media/storage';
import { POST } from './route';

function request(category) {
    return new Request('http://localhost/api/admin/media/items/upload', {
        method: 'POST', headers: { 'x-media-title': 'video', ...(category === undefined ? {} : { 'x-media-category-id': category }) }, body: new Uint8Array([0]), duplex: 'half',
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    writeMp4Upload.mockResolvedValue({ filePath: 'file.mp4', mimeType: 'video/mp4', sizeBytes: 1, durationSec: null });
    createMediaItem.mockResolvedValue({ id: 9 });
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

test('cleans up a written file when the later media create fails', async () => {
    prisma.mediaCategory.findUnique.mockResolvedValue({ id: 8 });
    createMediaItem.mockRejectedValue(new Error('db failure'));
    const response = await POST(request('8'));
    expect(response.status).toBe(500);
    expect(removeStoredMediaFile).toHaveBeenCalledWith('file.mp4');
});
