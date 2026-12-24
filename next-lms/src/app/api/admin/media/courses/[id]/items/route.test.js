/** @jest-environment node */
// 4d security: an instructor may only add media items they own (admin: any).
jest.mock('@/lib/prisma', () => {
    const db = {
        mediaCourse: { findUnique: jest.fn() },
        mediaItem: { findMany: jest.fn() },
        mediaCourseItem: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
        $transaction: jest.fn(),
    };
    return { __esModule: true, default: db };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { PUT } from './route';

const tx = { mediaCourseItem: { deleteMany: jest.fn(), createMany: jest.fn() } };
const INSTRUCTOR = { uid: 37, role: 'instructor', isAdmin: false };
const put = (ids) => PUT(new Request('http://localhost/x', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mediaItemIds: ids }) }), { params: Promise.resolve({ id: '6' }) });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(tx));
    requireSession.mockResolvedValue({ session: INSTRUCTOR, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValue({ id: 6n, createdById: 37n });
    const all = [{ id: 1n, createdById: 37n }, { id: 2n, createdById: 99n }, { id: 3n, createdById: 99n }];
    prisma.mediaItem.findMany.mockImplementation(async ({ where }) => all.filter((item) => where.id.in.map(String).includes(String(item.id))));
    prisma.mediaCourseItem.findMany.mockImplementation(async ({ select }) => (select?.mediaItem ? [] : [{ mediaItemId: 3n }]));
});

test("an instructor adding another user's item is 403 ITEM_FORBIDDEN and nothing changes", async () => {
    const response = await put([1, 2, 3]);
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe('ITEM_FORBIDDEN');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('an instructor may reorder/keep items already in the course plus their own', async () => {
    expect((await put([3, 1])).status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "UPDATE", entity: "MEDIA_COURSE", entityId: 6 }), tx);
    expect(tx.mediaCourseItem.deleteMany).toHaveBeenCalledWith({ where: { mediaCourseId: 6 } });
    expect(tx.mediaCourseItem.createMany).toHaveBeenCalledWith({
        data: [{ mediaCourseId: 6, mediaItemId: 3, sortOrder: 0 }, { mediaCourseId: 6, mediaItemId: 1, sortOrder: 1 }],
    });
});

test('admins may add any item; the response never includes file paths or owners', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
    expect((await put([1, 2, 3])).status).toBe(200);
    const select = prisma.mediaCourseItem.findMany.mock.calls.at(-1)[0].select;
    expect(JSON.stringify(select)).not.toMatch(/filePath|createdById|sizeBytes|mimeType/);
});

test('course item replacement does not commit when the audit write fails', async () => {
    const commit = jest.fn();
    prisma.$transaction.mockImplementationOnce(async (work) => {
        await work(tx);
        commit();
    });
    writeAdminAudit.mockRejectedValueOnce(new Error('audit unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        expect((await put([3, 1])).status).toBe(500);
        expect(tx.mediaCourseItem.createMany).toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
    } finally {
        log.mockRestore();
    }
});
