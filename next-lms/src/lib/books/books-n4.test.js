/** @jest-environment node */
// QA round 3 N4: pdfPath/pageCount are server-only; storage names never leave the API.
jest.mock('@/lib/prisma', () => {
    const db = {
        book: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
        bookCourse: { findMany: jest.fn(async () => []) },
        bookProgress: { findUnique: jest.fn(async () => null) },
        bookBookmark: { findMany: jest.fn(async () => []) },
        enrollment: { findFirst: jest.fn(async () => null) },
    };
    return { __esModule: true, default: db };
});
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET as adminList, POST as adminCreate } from '@/app/api/admin/books/route';
import { GET as adminGet, PATCH as adminPatch } from '@/app/api/admin/books/[id]/route';
import { POST as publish } from '@/app/api/admin/books/[id]/publish/route';
import { GET as learnerList } from '@/app/api/books/route';
import { GET as learnerGet } from '@/app/api/books/[id]/route';

const ROW = { id: 12n, title: 'คู่มือ', author: 'ผู้เขียน', description: null, category: 'x', coverPath: 'covers/0f8fad5b-d9cb-469f-a165-70867728950e.png', pdfPath: 'pdf/secret-name.pdf', pageCount: 4, visibility: 'public_learners', status: 'published', createdById: 37n, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, courses: [], progress: [] };
const STORAGE = /pdfPath|coverPath|secret-name|0f8fad5b/;
const keysAndValues = (value) => JSON.stringify(value);
const ADMIN = { uid: 1, role: 'admin', isAdmin: true, organizationId: 8 };
const LEARNER = { uid: 7, role: 'learner', isAdmin: false };
const json = (method, body) => new Request('http://localhost/x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ctx = { params: Promise.resolve({ id: '12' }) };

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: ADMIN, response: null });
    prisma.book.findMany.mockResolvedValue([ROW]);
    prisma.book.findFirst.mockResolvedValue(ROW);
    prisma.book.findUnique.mockResolvedValue(ROW);
    prisma.book.update.mockResolvedValue(ROW);
    prisma.book.create.mockImplementation(async ({ data }) => ({ ...ROW, ...data, id: 13n }));
});

test('no admin or learner payload carries a storage name', async () => {
    const payloads = [
        await (await adminList(new Request('http://localhost/x'))).json(),
        await (await adminGet(new Request('http://localhost/x'), ctx)).json(),
    ];
    requireSession.mockResolvedValue({ session: LEARNER, response: null });
    payloads.push(await (await learnerList(new Request('http://localhost/api/books'))).json());
    payloads.push(await (await learnerGet(new Request('http://localhost/x'), ctx)).json());
    for (const payload of payloads) expect(keysAndValues(payload)).not.toMatch(STORAGE);
    expect(payloads[3].book).toEqual(expect.objectContaining({ id: 12, hasPdf: true, coverUrl: '/api/books/12/cover' }));
});

test.each([['pdfPath', 'pdf/seed.pdf'], ['pageCount', 9], ['coverPath', 'covers/x.png']])('a client %s is refused on create and update', async (key, value) => {
    const created = await adminCreate(json('POST', { title: 'ใหม่', author: 'ก', [key]: value }));
    expect(created.status).toBe(400);
    expect((await created.json()).error.code).toBe('FIELD_SERVER_ONLY');
    const patched = await adminPatch(json('PATCH', { [key]: value }), ctx);
    expect((await patched.json()).error.code).toBe('FIELD_SERVER_ONLY');
    expect(prisma.book.create).not.toHaveBeenCalled();
    expect(prisma.book.update).not.toHaveBeenCalled();
});

test('a new book is a draft without a file; publishing it needs an uploaded PDF', async () => {
    const created = await adminCreate(json('POST', { title: 'ใหม่', author: 'ก', status: 'published' }));
    expect(created.status).toBe(201);
    expect(prisma.book.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ status: 'draft', pdfPath: '', pageCount: 0, coverPath: null }));
    prisma.book.findFirst.mockResolvedValue({ ...ROW, pdfPath: '', pageCount: 0 });
    const response = await publish(new Request('http://localhost/x', { method: 'POST' }), ctx);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('PDF_REQUIRED');
});
