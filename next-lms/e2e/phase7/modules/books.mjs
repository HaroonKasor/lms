/*
 * Phase 7 — E-books: admin authoring/upload/publish/bind and the learner reader APIs
 * (docs/testing/cases/books.md). QA-P7 books only; seeded books are read only.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const AB = '/api/admin/books';
const pdf = (pages = 3, extra = '') => Buffer.from(`%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj`).join('\n')}\n${extra}trailer << /Root 1 0 R >>\n%%EOF\n`);
async function upload(cookie, id, bytes, field = 'pdf', type = 'application/pdf') {
    const fd = new FormData(); fd.append(field, new Blob([bytes], { type }), field === 'pdf' ? 'b.pdf' : 'c.png');
    return req(`${AB}/${id}/upload`, { method: 'POST', cookie, form: fd });
}
async function makeBook(cookie, visibility = 'public_learners') {
    const r = await req(AB, { method: 'POST', cookie, body: { title: `${fx.TAG} หนังสือ`, author: 'คิวเอ', visibility } });
    if (![200, 201].includes(r.status)) throw new Error(`book ${r.status} ${r.text.slice(0, 120)}`);
    const id = r.data.book.id;
    fx.onCleanup(async (a) => { await req(`${AB}/${id}/courses`, { method: 'PUT', cookie: a, body: { courseIds: [] } }); await req(`${AB}/${id}`, { method: 'DELETE', cookie: a }); });
    return { id, response: r };
}

export default {
    name: 'books',
    catalogue: 'books.md',
    async setup() {
        const admin = await session('demo-admin');
        const b = await makeBook(admin);
        const up = await upload(admin, b.id, pdf(3));
        if (up.status !== 200) throw new Error(`upload ${up.status} ${up.text.slice(0, 120)}`);
        const pub = await req(`${AB}/${b.id}/publish`, { method: 'POST', cookie: admin, body: {} });
        if (pub.status !== 200) throw new Error(`publish ${pub.status} ${pub.text.slice(0, 120)}`);
        const u = await fx.learner('bk');
        const other = await fx.instructor('bo');
        return { admin, b, u, other, ids: { id: b.id }, ownedMarker: fx.TAG };
    },
    tests: [
        getOk('TC-BOK-0073', AB, 'admin', { check: (r, { s }) => { ok(r.text.includes(`"id":${s.b.id}`), 'QA book listed'); ok(!/pdfPath|coverPath/.test(r.text), 'no storage names'); }, expected: 'HTTP 200 list including the QA book; no pdfPath/coverPath.' }),
        t('TC-BOK-0076', 'POST /api/admin/books creates a draft without a file; server-only fields are refused', async ({ s }) => {
            eq(s.b.response.data.book.status, 'draft', 'draft'); eq(s.b.response.data.book.hasPdf, false, 'no pdf yet');
            st(await req(AB, { method: 'POST', cookie: s.admin, body: { title: 'x', pdfPath: '/etc/passwd' } }), 400, 'FIELD_SERVER_ONLY');
        }, { role: 'Admin', expected: 'Create → `{book:{status:"draft", hasPdf:false}}`; a body with `pdfPath` → HTTP 400 `FIELD_SERVER_ONLY`.' }),
        t('TC-BOK-0101', 'POST /api/admin/books/[id]/publish without a PDF is refused', async ({ s }) => {
            const b = await makeBook(s.admin);
            st(await req(`${AB}/${b.id}/publish`, { method: 'POST', cookie: s.admin, body: {} }), 409, 'PDF_REQUIRED');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 409 `PDF_REQUIRED`.' }),
        t('TC-BOK-0026', 'POST /api/admin/books/[id]/upload accepts a PDF and counts its pages', async ({ s }) => {
            const book = (await req(`${AB}/${s.b.id}`, { cookie: s.admin })).data.book;
            eq(book.pageCount, 3, 'pageCount'); eq(book.hasPdf, true, 'hasPdf');
        }, { role: 'Admin', expected: 'HTTP 200; the book has `hasPdf:true, pageCount:3`.' }),
        t('TC-BOK-0102', 'POST /api/admin/books/[id]/upload rejects a non-PDF and an encrypted PDF', async ({ s }) => {
            const b = await makeBook(s.admin);
            st(await upload(s.admin, b.id, Buffer.from('not a pdf')), 400);
            st(await upload(s.admin, b.id, pdf(1, '/Encr#79pt 5 0 R\n')), 400);
        }, { role: 'Admin', type: 'security', data: 'plain text bytes; a PDF with an escaped `/Encr#79pt` trailer key', expected: 'Both HTTP 400; no file is stored.' }),
        getOk('TC-BOK-0033', `${AB}/[id]`, 'admin', { path: ({ s }) => `${AB}/${s.b.id}`, expected: 'HTTP 200 `{book}` allowlisted payload.' }),
        t('TC-BOK-0038', 'PATCH /api/admin/books/[id] updates the title', async ({ s }) => {
            st(await req(`${AB}/${s.b.id}`, { method: 'PATCH', cookie: s.admin, body: { title: `${fx.TAG} หนังสือ 2` } }), 200);
            eq((await one('SELECT title FROM books WHERE id=?', [s.b.id])).title, `${fx.TAG} หนังสือ 2`, 'db');
        }, { role: 'Admin', expected: 'HTTP 200; books.title updated.' }),
        t('TC-BOK-0052', 'POST /api/admin/books/[id]/publish publishes a book with a PDF', async ({ s }) => {
            eq((await one('SELECT status FROM books WHERE id=?', [s.b.id])).status, 'published', 'status');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{book, checklist}`; status `published`.' }),

        getOk('TC-BOK-0103', '/api/books', 'learner', { title: 'GET /api/books lists the published public QA book on the shelf', path: `/api/books?query=${encodeURIComponent(fx.TAG)}`, check: (r, { s }) => ok(r.text.includes(`"id":${s.b.id}`), 'QA book on the shelf'), expected: 'HTTP 200 `{items, page, limit, total}` including the QA book.' }),
        t('TC-BOK-0001', 'GET /api/books/[id] returns the book, progress and bookmarks to a learner', async ({ s }) => {
            const r = await req(`/api/books/${s.b.id}`, { cookie: s.u.cookie });
            st(r, 200); eq(r.data.book.id, s.b.id, 'id'); ok(Array.isArray(r.data.bookmarks), 'bookmarks'); ok(!/pdfPath|coverPath/.test(r.text), 'no storage names');
        }, { role: 'Learner', expected: 'HTTP 200 `{book, progress, bookmarks, toc:[]}`; no storage names.' }),
        t('TC-BOK-0009', 'GET /api/books/[id]/file serves the PDF inline and honours a byte range', async ({ s }) => {
            const full = await req(`/api/books/${s.b.id}/file`, { cookie: s.u.cookie });
            st(full, 200); eq(full.headers.get('content-type'), 'application/pdf', 'type'); ok(/inline/.test(full.headers.get('content-disposition') || ''), 'inline'); eq(full.headers.get('x-content-type-options'), 'nosniff', 'nosniff');
            const part = await req(`/api/books/${s.b.id}/file`, { cookie: s.u.cookie, headers: { range: 'bytes=0-4' } });
            st(part, 206); eq(part.buf.toString(), '%PDF-', 'first 5 bytes');
        }, { role: 'Learner', expected: 'HTTP 200 `application/pdf` inline with nosniff; `Range: bytes=0-4` → HTTP 206 `%PDF-`.' }),
        t('TC-BOK-0012', 'GET /api/books/[id]/cover answers 404 when no cover was uploaded', async ({ s }) => {
            st(await req(`/api/books/${s.b.id}/cover`, { cookie: s.u.cookie }), 404);
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 (no cover); no file path disclosed.' }),
        t('TC-BOK-0004', 'PUT /api/books/[id]/progress saves the page and validates the range', async ({ s }) => {
            const r = await req(`/api/books/${s.b.id}/progress`, { method: 'PUT', cookie: s.u.cookie, body: { page: 2 } });
            st(r, 200); eq(r.data.progress.page ?? r.data.progress.lastPage, 2, 'page');
            st(await req(`/api/books/${s.b.id}/progress`, { method: 'PUT', cookie: s.u.cookie, body: { page: 4 } }), 400);
            st(await req(`/api/books/${s.b.id}/progress`, { method: 'PUT', cookie: s.u.cookie, body: { page: 0 } }), 400);
        }, { role: 'Learner', type: 'boundary', data: 'page 2 (valid), 0 and 4 (pageCount 3)', expected: 'page 2 → HTTP 200 `{progress}`; page 0 and page 4 → HTTP 400.' }),
        t('TC-BOK-0020', 'POST /api/books/[id]/bookmarks adds a bookmark; a 201-character note is refused', async ({ s }) => {
            const r = await req(`/api/books/${s.b.id}/bookmarks`, { method: 'POST', cookie: s.u.cookie, body: { page: 1, note: 'บทนำ' } });
            st(r, [200, 201]); eq(r.data.bookmark.page, 1, 'page');
            st(await req(`/api/books/${s.b.id}/bookmarks`, { method: 'POST', cookie: s.u.cookie, body: { page: 2, note: 'x'.repeat(201) } }), 400);
        }, { role: 'Learner', type: 'boundary', expected: 'HTTP 200 `{bookmark:{page:1}}`; note of 201 characters → HTTP 400.' }),
        t('TC-BOK-0015', 'DELETE /api/books/[id]/bookmarks/[page] removes the bookmark', async ({ s }) => {
            st(await req(`/api/books/${s.b.id}/bookmarks/1`, { method: 'DELETE', cookie: s.u.cookie }), 204);
            const r = await req(`/api/books/${s.b.id}`, { cookie: s.u.cookie });
            ok(!r.data.bookmarks.some((b) => b.page === 1), 'bookmark gone');
        }, { role: 'Learner', expected: 'HTTP 204; the bookmark is no longer listed.' }),
        t('TC-BOK-0066', 'PUT /api/admin/books/[id]/courses binds the book; a course_only book needs an enrolment', async ({ s }) => {
            const c = await fx.openCourse();
            const b = await makeBook(s.admin, 'course_only');
            st(await upload(s.admin, b.id, pdf(2)), 200); st(await req(`${AB}/${b.id}/publish`, { method: 'POST', cookie: s.admin, body: {} }), 200);
            st(await req(`${AB}/${b.id}/courses`, { method: 'PUT', cookie: s.admin, body: { courseIds: [c.courseId] } }), 200);
            const v = await fx.learner('bc');
            st(await req(`/api/books/${b.id}`, { cookie: v.cookie }), [403, 404]);
            st(await fx.enrol(v.cookie, c.courseId, c.roundId), 200);
            st(await req(`/api/books/${b.id}`, { cookie: v.cookie }), 200);
            s.bound = { book: b.id, course: c.courseId };
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; before enrolment the learner gets 403/404, after enrolling in the bound course HTTP 200.' }),
        t('TC-BOK-0045', 'DELETE /api/admin/books/[id] refuses a bound book, then soft-deletes once unbound', async ({ s }) => {
            st(await req(`${AB}/${s.bound.book}`, { method: 'DELETE', cookie: s.admin }), 409, 'BOOK_IN_USE');
            st(await req(`${AB}/${s.bound.book}/courses`, { method: 'PUT', cookie: s.admin, body: { courseIds: [] } }), 200);
            st(await req(`${AB}/${s.bound.book}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
            st(await req(`/api/books/${s.bound.book}`, { cookie: s.u.cookie }), 404);
        }, { role: 'Admin', type: 'state transition', expected: 'Bound → HTTP 409 `BOOK_IN_USE`; after unbinding, DELETE → HTTP 200 and the book is gone for learners (404).' }),
        t('TC-BOK-0059', 'POST /api/admin/books/[id]/hide hides the book from learners', async ({ s }) => {
            st(await req(`${AB}/${s.b.id}/hide`, { method: 'POST', cookie: s.admin, body: {} }), 200);
            st(await req(`/api/books/${s.b.id}`, { cookie: s.u.cookie }), [403, 404]);
            eq((await one('SELECT visibility v FROM books WHERE id=?', [s.b.id])).v, 'hidden', 'visibility hidden');
            st(await req(`${AB}/${s.b.id}`, { method: 'PATCH', cookie: s.admin, body: { visibility: 'public_learners' } }), 200);
            st(await req(`/api/books/${s.b.id}`, { cookie: s.u.cookie }), 200);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; visibility becomes `hidden` and the learner gets 403 `BOOK_FORBIDDEN`; PATCH visibility back to `public_learners` restores access.' }),
        t('TC-BOK-0104', 'PUT /api/books/[id]/progress rate-limits the 21st write in a minute', async ({ s }) => {
            const v = await fx.learner('br'); let last;
            for (let i = 0; i < 21; i += 1) last = await req(`/api/books/${s.b.id}/progress`, { method: 'PUT', cookie: v.cookie, body: { page: 1 } });
            st(last, 429);
        }, { role: 'Learner', type: 'boundary', data: '21 writes (limit 20 / minute / user / book)', expected: 'The 21st write is HTTP 429.' }),

        idor('TC-BOK-0030', 'POST', `${AB}/[id]/upload`),
        idor('TC-BOK-0036', 'GET', `${AB}/[id]`),
        idor('TC-BOK-0042', 'PATCH', `${AB}/[id]`, { body: { title: 'hijack' } }),
        idor('TC-BOK-0049', 'DELETE', `${AB}/[id]`),
        idor('TC-BOK-0056', 'POST', `${AB}/[id]/publish`),
        idor('TC-BOK-0063', 'POST', `${AB}/[id]/hide`),
        idor('TC-BOK-0070', 'PUT', `${AB}/[id]/courses`, { body: { courseIds: [] } }),
        perm('TC-BOK-0002', 'GET', '/api/books/[id]', 'anonymous'),
        missing('TC-BOK-0003', 'GET', '/api/books/[id]', 'learner'),
        perm('TC-BOK-0006', 'PUT', '/api/books/[id]/progress', 'anonymous'),
        missing('TC-BOK-0007', 'PUT', '/api/books/[id]/progress', 'learner'),
        perm('TC-BOK-0010', 'GET', '/api/books/[id]/file', 'anonymous'),
        missing('TC-BOK-0011', 'GET', '/api/books/[id]/file', 'learner'),
        perm('TC-BOK-0013', 'GET', '/api/books/[id]/cover', 'anonymous'),
        missing('TC-BOK-0014', 'GET', '/api/books/[id]/cover', 'learner'),
        perm('TC-BOK-0017', 'DELETE', '/api/books/[id]/bookmarks/[page]', 'anonymous'),
        missing('TC-BOK-0018', 'DELETE', '/api/books/[id]/bookmarks/[page]', 'learner'),
        perm('TC-BOK-0022', 'POST', '/api/books/[id]/bookmarks', 'anonymous'),
        missing('TC-BOK-0023', 'POST', '/api/books/[id]/bookmarks', 'learner'),
        perm('TC-BOK-0025', 'GET', '/api/books', 'anonymous'),
        perm('TC-BOK-0028', 'POST', '/api/admin/books/[id]/upload', 'anonymous'),
        perm('TC-BOK-0029', 'POST', '/api/admin/books/[id]/upload', 'learner'),
        missing('TC-BOK-0031', 'POST', '/api/admin/books/[id]/upload', 'admin'),
        perm('TC-BOK-0034', 'GET', '/api/admin/books/[id]', 'anonymous'),
        perm('TC-BOK-0035', 'GET', '/api/admin/books/[id]', 'learner'),
        missing('TC-BOK-0037', 'GET', '/api/admin/books/[id]', 'admin'),
        perm('TC-BOK-0040', 'PATCH', '/api/admin/books/[id]', 'anonymous'),
        perm('TC-BOK-0041', 'PATCH', '/api/admin/books/[id]', 'learner'),
        missing('TC-BOK-0043', 'PATCH', '/api/admin/books/[id]', 'admin'),
        perm('TC-BOK-0047', 'DELETE', '/api/admin/books/[id]', 'anonymous'),
        perm('TC-BOK-0048', 'DELETE', '/api/admin/books/[id]', 'learner'),
        missing('TC-BOK-0050', 'DELETE', '/api/admin/books/[id]', 'admin'),
        perm('TC-BOK-0054', 'POST', '/api/admin/books/[id]/publish', 'anonymous'),
        perm('TC-BOK-0055', 'POST', '/api/admin/books/[id]/publish', 'learner'),
        missing('TC-BOK-0057', 'POST', '/api/admin/books/[id]/publish', 'admin'),
        perm('TC-BOK-0061', 'POST', '/api/admin/books/[id]/hide', 'anonymous'),
        perm('TC-BOK-0062', 'POST', '/api/admin/books/[id]/hide', 'learner'),
        missing('TC-BOK-0064', 'POST', '/api/admin/books/[id]/hide', 'admin'),
        perm('TC-BOK-0068', 'PUT', '/api/admin/books/[id]/courses', 'anonymous'),
        perm('TC-BOK-0069', 'PUT', '/api/admin/books/[id]/courses', 'learner'),
        missing('TC-BOK-0071', 'PUT', '/api/admin/books/[id]/courses', 'admin'),
        perm('TC-BOK-0074', 'GET', '/api/admin/books', 'anonymous'),
        perm('TC-BOK-0075', 'GET', '/api/admin/books', 'learner'),
        perm('TC-BOK-0078', 'POST', '/api/admin/books', 'anonymous'),
        perm('TC-BOK-0079', 'POST', '/api/admin/books', 'learner'),
    ],
};
