/** @jest-environment node */
// Phase 6 gap 2: book admin payload (file size, original name, language),
// cover removal, and the in-use delete guard.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        book: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn() },
        bookCourse: { findMany: jest.fn(async () => []) },
        section: { findMany: jest.fn(async () => []) },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 1, isAdmin: true, role: 'admin', organizationId: 1 }, response: null })) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/books/access', () => ({ canReadBook: jest.fn() }));

import fs from 'fs';
import { ReadableStream } from 'stream/web';
import prisma from '@/lib/prisma';
import { mapAdminBook, validateBookInput } from './service';
import { sanitizeUploadName } from './storage';
import { parseMultipartFiles } from './multipart';
import { DELETE as deleteBook, PATCH as patchBook } from '@/app/api/admin/books/[id]/route';
import { DELETE as deleteCover } from '@/app/api/admin/books/[id]/cover/route';

// Invisible characters are built from code points so none sits in this file.
const RLO = String.fromCharCode(0x202e);
const ZWSP = String.fromCharCode(0x200b);
const params = { params: Promise.resolve({ id: '7' }) };
const owned = (patch = {}) => ({ id: 7n, createdById: 1n, title: 'T', pageCount: 12, status: 'draft', visibility: 'public_learners', pdfPath: 'a.pdf', coverPath: 'c.png', ...patch });
const req = (method, body) => new Request('http://localhost/api/admin/books/7', { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => { jest.clearAllMocks(); prisma.book.findFirst.mockResolvedValue(owned()); });

describe('sanitizeUploadName', () => {
    test.each([
        ['C:\\fakepath\\คู่มือ บทที่ 1.pdf', 'คู่มือ บทที่ 1.pdf'],
        ['/etc/passwd', 'passwd'],
        [`cv${RLO}fdp.exe`, 'cvfdp.exe'],
        [`a${ZWSP}b.pdf`, 'ab.pdf'],
        ['  ..hidden.pdf  ', 'hidden.pdf'],
        ['tab\tand\nnewline.pdf', 'tabandnewline.pdf'],
        ['two   spaces.pdf', 'two spaces.pdf'],
    ])('%p → %p', (input, output) => {
        expect(sanitizeUploadName(input)).toBe(output);
    });

    test('nothing printable, or not a string, is null', () => {
        expect(sanitizeUploadName(RLO)).toBeNull();
        expect(sanitizeUploadName('')).toBeNull();
        expect(sanitizeUploadName(null)).toBeNull();
        expect(sanitizeUploadName(42)).toBeNull();
    });

    test('a long name is cut to 200 characters and keeps its extension', () => {
        const name = sanitizeUploadName(`${'ก'.repeat(300)}.pdf`);
        expect(name).toHaveLength(200);
        expect(name.endsWith('.pdf')).toBe(true);
    });
});

describe('multipart keeps the client file name for display', () => {
    const requestFor = (disposition) => {
        const head = `--b\r\nContent-Disposition: form-data; name="pdf"${disposition ? `; ${disposition}` : ''}\r\nContent-Type: application/pdf\r\n\r\n`;
        const bytes = Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from('%PDF-1.4'), Buffer.from('\r\n--b--\r\n')]);
        const stream = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
        return { headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'multipart/form-data; boundary=b' : null) }, body: stream };
    };
    test.each([
        [`filename="${Buffer.from('คู่มือ.pdf', 'utf8').toString('latin1')}"`, 'คู่มือ.pdf'],
        ["filename=\"x.pdf\"; filename*=UTF-8''%E0%B8%84%E0%B8%B9%E0%B9%88%E0%B8%A1%E0%B8%B7%E0%B8%AD.pdf", 'คู่มือ.pdf'],
        ['', null],
    ])('%p → %p', async (disposition, filename) => {
        const parsed = await parseMultipartFiles(requestFor(disposition), { parts: { pdf: { maxBytes: 1000 } }, maxBodyBytes: 5000 });
        try {
            expect(parsed.uploads.pdf.filename).toBe(filename);
            expect(fs.existsSync(parsed.uploads.pdf.tempPath)).toBe(true);
        } finally { await parsed.cleanup(); }
    });
});

describe('admin payload', () => {
    const row = { id: 7n, title: 'T', author: 'A', description: null, category: null, language: 'th', coverPath: 'c.png', pdfPath: 'a.pdf', pageCount: 12, visibility: 'public_learners', status: 'draft', createdById: 1n, createdAt: new Date(), updatedAt: new Date(), pdfSize: 4194402n, pdfOriginalName: 'คู่มือ.pdf', courses: [{ courseId: 46n }] };

    test('mapAdminBook adds fileSize, originalFileName, courseIds and language, never a storage name', () => {
        const out = mapAdminBook(row);
        expect(out).toMatchObject({ id: 7, fileSize: 4194402, originalFileName: 'คู่มือ.pdf', courseIds: [46], language: 'th', coverUrl: '/api/books/7/cover' });
        expect(JSON.stringify(out)).not.toMatch(/a\.pdf|c\.png|pdfPath|coverPath/);
        expect(mapAdminBook({ ...row, pdfSize: null, pdfOriginalName: null })).toMatchObject({ fileSize: null, originalFileName: null });
    });

    test.each([['th', 'th'], ['en', 'en'], [null, null]])('language %p is accepted', (language, stored) => {
        expect(validateBookInput({ language }, true).language).toBe(stored);
    });

    test.each(['fr', 'TH', 'thai', 1])('language %p is refused with 400', (language) => {
        expect(() => validateBookInput({ language }, true)).toThrow(expect.objectContaining({ status: 400 }));
    });
});

describe('admin routes', () => {
    test('DELETE refuses a bound book with 409 BOOK_IN_USE and the course ids', async () => {
        prisma.bookCourse.findMany.mockResolvedValueOnce([{ courseId: 47n }, { courseId: 46n }]);
        prisma.section.findMany.mockResolvedValueOnce([{ courseId: 46n }, { courseId: 50n }]);
        const response = await deleteBook(req('DELETE'), params);
        expect(response.status).toBe(409);
        await expect(response.json()).resolves.toMatchObject({ error: { code: 'BOOK_IN_USE', courseIds: [46, 47, 50] } });
        expect(prisma.book.update).not.toHaveBeenCalled();
    });

    test('DELETE of an unbound book soft-deletes it', async () => {
        expect((await deleteBook(req('DELETE'), params)).status).toBe(204);
        expect(prisma.book.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { deletedAt: expect.any(Date) } });
    });

    test('PATCH status=published without a PDF is 409 PDF_REQUIRED', async () => {
        prisma.book.findFirst.mockResolvedValueOnce(owned({ pdfPath: '', pageCount: 0 }));
        const response = await patchBook(req('PATCH', { status: 'published' }), params);
        expect(response.status).toBe(409);
        expect((await response.json()).error.code).toBe('PDF_REQUIRED');
        expect(prisma.book.update).not.toHaveBeenCalled();
    });

    test('cover DELETE clears the cover; a book without one is 404', async () => {
        const unlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
        try {
            expect((await deleteCover(req('DELETE'), params)).status).toBe(204);
            expect(prisma.book.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { coverPath: null } });
            expect(unlink).toHaveBeenCalledTimes(1);
            prisma.book.findFirst.mockResolvedValueOnce(owned({ coverPath: null }));
            const missing = await deleteCover(req('DELETE'), params);
            expect(missing.status).toBe(404);
            expect((await missing.json()).error.code).toBe('COVER_NOT_FOUND');
        } finally { unlink.mockRestore(); }
    });
});
