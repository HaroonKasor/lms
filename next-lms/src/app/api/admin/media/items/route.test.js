/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { mediaItem: { findMany: jest.fn(), count: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/media/service', () => ({ createMediaItem: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { createMediaItem } from '@/lib/media/service';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { GET, POST } from './route';

const tx = {};
const request = (query = '') => new Request(`http://localhost/api/admin/media/items${query}`);

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    requireSession.mockResolvedValue({ session: { uid: 7, organizationId: 1, role: 'instructor', isAdmin: false }, response: null });
    prisma.mediaItem.findMany.mockResolvedValue([{ id: 3, type: 'MP4', categoryId: null, _count: { courseItems: 2 } }]);
    prisma.mediaItem.count.mockResolvedValue(1);
});

test('staff list selects a media ID without a storage path and limits instructor scope', async () => {
    const response = await GET(request('?type=MP4&page=2'));
    expect(response.status).toBe(200);
    const query = prisma.mediaItem.findMany.mock.calls[0][0];
    expect(query).toMatchObject({ where: { createdById: 7, type: 'MP4' }, skip: 20, take: 20 });
    expect(query.select).not.toHaveProperty('filePath');
    expect(query.select).not.toHaveProperty('createdById');
    const body = await response.json();
    expect(body.items[0]).toMatchObject({ id: 3, type: 'MP4', usageCount: 2 });
    expect(body.items[0]).not.toHaveProperty('filePath');
});

test('anonymous list is denied before querying media', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 401 }) });
    expect((await GET(request())).status).toBe(401);
    expect(prisma.mediaItem.findMany).not.toHaveBeenCalled();
});

test.each(['?page=1.5', '?page=10001', '?categoryId=-1', '?type=bogus', '?active=bogus'])('rejects invalid list filters %s', async (query) => {
    expect((await GET(request(query))).status).toBe(400);
    expect(prisma.mediaItem.findMany).not.toHaveBeenCalled();
});

test('YouTube create audits the mutation and only returns display fields', async () => {
    createMediaItem.mockResolvedValue({ id: 9, type: 'YOUTUBE', createdById: 7, filePath: null });
    const response = await POST(new Request(request().url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Video', youtubeId: 'dQw4w9WgXcQ' }),
    }));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: 9, type: 'YOUTUBE' });
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'MEDIA_ITEM', entityId: 9 }), tx);
    expect(createMediaItem).toHaveBeenCalledWith(expect.any(Object), tx);
});

test('a YouTube create does not commit when the audit write fails', async () => {
    const commit = jest.fn();
    prisma.$transaction.mockImplementationOnce(async (work) => {
        const result = await work(tx);
        commit(result);
        return result;
    });
    createMediaItem.mockResolvedValueOnce({ id: 9 });
    writeAdminAudit.mockRejectedValueOnce(new Error('audit unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await POST(new Request(request().url, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Video', youtubeId: 'dQw4w9WgXcQ' }),
        }));
        expect(response.status).toBe(500);
        expect(createMediaItem).toHaveBeenCalledWith(expect.any(Object), tx);
        expect(commit).not.toHaveBeenCalled();
    } finally {
        log.mockRestore();
    }
});
