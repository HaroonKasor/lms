/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import BookList from './BookList';
import BookEditor from './BookEditor';
import { bookPayload, deleteBlocked, filterBooks, formFromBook, pageOf, rowStatus, titleFromFile, validateForm } from './model';
import { eb } from './strings';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/e-publication',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn(), normaliseError: () => ({ code: 'X', message: 'x', field: null }) }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

const BOOKS = [
    { id: 1, title: 'คู่มือความปลอดภัย', author: 'ทีมความปลอดภัย', status: 'published', visibility: 'course_only', hasPdf: true, pageCount: 12, courseIds: [50, 53], coverUrl: null, updatedAt: '2026-11-14T02:12:00Z' },
    { id: 2, title: 'หลักการบริการลูกค้า', author: 'ฝ่ายฝึกอบรม', status: 'draft', visibility: 'course_only', hasPdf: false, pageCount: 0, courseIds: [], coverUrl: null, updatedAt: '2026-11-13T02:12:00Z' },
    { id: 3, title: 'นโยบาย PDPA', author: 'ฝ่ายกฎหมาย', status: 'published', visibility: 'hidden', hasPdf: true, pageCount: 4, courseIds: [], coverUrl: null, updatedAt: null },
];

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        if (key === 'GET /api/admin/books') return ok({ books: BOOKS });
        if (key === 'GET /api/admin/courses') return ok({ courses: [{ id: 50, title: 'ความปลอดภัย 101' }, { id: 53, title: 'ปฐมนิเทศ' }] });
        return fail(404, 'NOT_FOUND');
    });
}
const calls = (method, re) => apiFetch.mock.calls.filter(([path, o = {}]) => (o.method || 'GET') === method && re.test(path));
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => jest.clearAllMocks());

describe('model', () => {
    test('payload is an allow-list: server-only file fields never leave the form', () => {
        const body = bookPayload({ title: ' A ', author: 'B', description: 'd', category: 'c', visibility: 'nope', pdfPath: '/etc/passwd', pageCount: 9, coverPath: 'x', courseIds: [1] });
        expect(body).toEqual({ title: 'A', author: 'B', description: 'd', category: 'c', visibility: 'course_only', language: null });
        expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['pdfPath', 'pageCount', 'coverPath']));
    });
    test('validation, status, filters, paging, title from file', () => {
        expect(validateForm({ title: '', author: ' ' }, eb)).toEqual({ title: eb.titleRequired, author: eb.authorRequired, language: eb.languageRequired });
        expect(validateForm({ title: 'a', author: 'b', language: 'th' }, eb)).toEqual({});
        expect(bookPayload({ title: 'a', author: 'b', language: 'en' }).language).toBe('en');
        expect(bookPayload({ title: 'a', author: 'b', language: 'fr' }).language).toBeNull();
        expect(validateForm({ title: 'x'.repeat(256), author: 'a' }, eb).title).toBe(eb.tooLong(255));
        expect(rowStatus(BOOKS[2])).toBe('hidden');
        expect(filterBooks(BOOKS, { q: 'pdpa' }).map((b) => b.id)).toEqual([3]);
        expect(filterBooks(BOOKS, { status: 'draft' }).map((b) => b.id)).toEqual([2]);
        expect(pageOf([1, 2, 3], 9, 2)).toEqual({ page: 2, rows: [3], total: 3 });
        expect(deleteBlocked(BOOKS[0])).toBe(true);
        expect(deleteBlocked(BOOKS[1])).toBe(false);
        expect(titleFromFile('คู่มือพนักงานใหม่.pdf')).toBe('คู่มือพนักงานใหม่');
        expect(formFromBook({ courseIds: ['5', 'x', -1] }).courseIds).toEqual([5]);
    });
});

describe('list', () => {
    test('rows, course chips and the four states', async () => {
        routeApi();
        wrap(<BookList user={ADMIN} />);
        expect(await screen.findByText('คู่มือความปลอดภัย')).toBeInTheDocument();
        expect(screen.getByText('ความปลอดภัย 101')).toBeInTheDocument();
        expect(screen.getByText('+1')).toBeInTheDocument();
        expect(screen.getAllByText(eb.notBound).length).toBeGreaterThan(0);
        await userEvent.type(screen.getByRole('searchbox'), 'ไม่มีเล่มนี้');
        expect(await screen.findByText(eb.noResults('ไม่มีเล่มนี้'))).toBeInTheDocument();
    });

    test('error state has a retry that reloads', async () => {
        routeApi({ 'GET /api/admin/books': () => fail(500, 'INTERNAL_ERROR') });
        wrap(<BookList user={ADMIN} />);
        const retry = await screen.findByRole('button', { name: 'ลองใหม่' });
        routeApi();
        await userEvent.click(retry);
        expect(await screen.findByText('คู่มือความปลอดภัย')).toBeInTheDocument();
    });

    test('empty state offers the add button', async () => {
        routeApi({ 'GET /api/admin/books': () => ok({ books: [] }) });
        wrap(<BookList user={ADMIN} />);
        expect(await screen.findByText(eb.emptyTitle)).toBeInTheDocument();
    });

    test('delete is disabled with the reason while a course uses the book', async () => {
        routeApi();
        wrap(<BookList user={ADMIN} />);
        await screen.findByText('คู่มือความปลอดภัย');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ คู่มือความปลอดภัย' }));
        const item = await screen.findByRole('menuitem', { name: new RegExp(eb.menuDelete) });
        expect(item).toHaveAttribute('aria-disabled', 'true');
        expect(item).toHaveTextContent(eb.usedIn(2));
    });

    test('delete re-reads the book and shows the block when a course was bound meanwhile', async () => {
        routeApi({ 'GET /api/admin/books/2': () => ok({ book: { ...BOOKS[1], courseIds: [53] } }) });
        wrap(<BookList user={ADMIN} />);
        await screen.findByText('หลักการบริการลูกค้า');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ หลักการบริการลูกค้า' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(eb.menuDelete) }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.click(within(dialog).getByRole('button', { name: eb.deleteConfirm }));
        expect(await screen.findByText(eb.blockedTitle(1))).toBeInTheDocument();
        expect(calls('DELETE', /\/api\/admin\/books\/2$/)).toHaveLength(0);
    });

    test('a 409 BOOK_IN_USE (bound through a course section) opens E3.1 with the server course list', async () => {
        const inUse = { status: 409, code: 'BOOK_IN_USE', message: 'หนังสือนี้ถูกใช้ในหลักสูตรอยู่ ยกเลิกการผูกก่อนจึงจะลบได้', field: null };
        routeApi({
            'GET /api/admin/books/2': () => ok({ book: BOOKS[1] }),
            'DELETE /api/admin/books/2': () => Promise.resolve({ ok: false, status: 409, data: { error: { ...inUse, courseIds: [53, 99] } }, error: inUse }),
        });
        wrap(<BookList user={ADMIN} />);
        await screen.findByText('หลักการบริการลูกค้า');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ หลักการบริการลูกค้า' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(eb.menuDelete) }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: eb.deleteConfirm }));
        const blocked = await screen.findByRole('dialog', { name: eb.blockedTitle(2) });
        expect(within(blocked).getByText('ปฐมนิเทศ')).toBeInTheDocument();
        expect(within(blocked).getByText(eb.courseFallback(99))).toBeInTheDocument();
        expect(within(blocked).getByText(eb.blockedWarning(2))).toBeInTheDocument();
        expect(calls('DELETE', /\/api\/admin\/books\/2$/)).toHaveLength(1);
    });

    test('unpublish asks first, then PATCHes status draft only', async () => {
        routeApi({ 'PATCH /api/admin/books/1': () => ok({ book: { ...BOOKS[0], status: 'draft' } }) });
        wrap(<BookList user={ADMIN} />);
        await screen.findByText('คู่มือความปลอดภัย');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ คู่มือความปลอดภัย' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(eb.menuUnpublish) }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(eb.unpublishCount(2))).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: eb.unpublishConfirm }));
        await waitFor(() => expect(calls('PATCH', /\/api\/admin\/books\/1$/)).toHaveLength(1));
        expect(calls('PATCH', /\/api\/admin\/books\/1$/)[0][1].body).toEqual({ status: 'draft' });
    });
});

describe('editor', () => {
    test('new: required fields stop the save before any request', async () => {
        routeApi();
        wrap(<BookEditor user={ADMIN} editId={null} />);
        await userEvent.click(await screen.findByRole('button', { name: eb.saveDraft }));
        expect(await screen.findByText(eb.titleRequired)).toBeInTheDocument();
        expect(screen.getByText(eb.authorRequired)).toBeInTheDocument();
        expect(calls('POST', /\/api\/admin\/books$/)).toHaveLength(0);
    });

    test('new draft: POST sends only editable fields, then binds courses', async () => {
        routeApi({
            'POST /api/admin/books': () => ok({ book: { id: 77 } }, 201),
            'PUT /api/admin/books/77/courses': () => ok({ courseIds: [] }),
        });
        wrap(<BookEditor user={ADMIN} editId={null} />);
        await userEvent.type(await screen.findByLabelText(/ชื่อหนังสือ/), 'QA เล่มใหม่');
        await userEvent.type(screen.getByLabelText(/ผู้แต่ง/), 'QA ทีม');
        await userEvent.click(screen.getByRole('button', { name: eb.saveDraft }));
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/e-publication'));
        const body = calls('POST', /\/api\/admin\/books$/)[0][1].body;
        expect(body).toEqual({ title: 'QA เล่มใหม่', author: 'QA ทีม', description: '', category: '', visibility: 'course_only', language: 'th' });
        expect(calls('POST', /publish$/)).toHaveLength(0);
    });

    test('a non-PDF file is rejected on the client with the Figma copy', async () => {
        routeApi();
        wrap(<BookEditor user={ADMIN} editId={null} />);
        await screen.findByRole('button', { name: eb.saveDraft });
        const input = document.querySelector('input[type=file]');
        await userEvent.upload(input, new File(['x'], 'รายงาน.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), { applyAccept: false });
        expect(await screen.findByText(eb.fileWrongType('.docx'))).toBeInTheDocument();
    });

    test('edit: a published book shows "บันทึก", the server file row and no publish button', async () => {
        routeApi({ 'GET /api/admin/books/1': () => ok({ book: BOOKS[0] }) });
        wrap(<BookEditor user={ADMIN} editId="1" />);
        expect(await screen.findByText(eb.fileUploaded)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: eb.save })).toBeDisabled();
        expect(screen.queryByRole('button', { name: eb.publish })).not.toBeInTheDocument();
    });

    test('edit: the file row shows the uploaded name and size; language loads into the ภาษา field', async () => {
        const book = { ...BOOKS[0], pageCount: 128, originalFileName: 'คู่มือพนักงานใหม่.pdf', fileSize: 22858956, language: 'en' };
        routeApi({ 'GET /api/admin/books/1': () => ok({ book }) });
        wrap(<BookEditor user={ADMIN} editId="1" />);
        expect(await screen.findByText('คู่มือพนักงานใหม่.pdf')).toBeInTheDocument();
        expect(screen.getByText('21.8 MB · 128 หน้า')).toBeInTheDocument();
        expect(screen.getAllByText(eb.languages.en).length).toBeGreaterThan(0);
    });

    test('edit: an old upload without a name or size still shows the generic row', async () => {
        routeApi({ 'GET /api/admin/books/1': () => ok({ book: { ...BOOKS[0], originalFileName: null, fileSize: null } }) });
        wrap(<BookEditor user={ADMIN} editId="1" />);
        expect(await screen.findByText(eb.fileOnServer)).toBeInTheDocument();
        expect(screen.getByText(eb.fileMeta(12))).toBeInTheDocument();
    });

    test('edit: an old book without a language must pick one before saving', async () => {
        routeApi({ 'GET /api/admin/books/1': () => ok({ book: { ...BOOKS[0], language: null } }) });
        wrap(<BookEditor user={ADMIN} editId="1" />);
        await userEvent.type(await screen.findByLabelText(/ชื่อหนังสือ/), ' ฉบับใหม่');
        await userEvent.click(screen.getByRole('button', { name: eb.save }));
        expect(await screen.findByText(eb.languageRequired)).toBeInTheDocument();
        expect(calls('PATCH', /\/api\/admin\/books\/1$/)).toHaveLength(0);
    });

    test('edit: "ลบภาพปก" asks, then DELETEs the cover and falls back to the colour card', async () => {
        routeApi({
            'GET /api/admin/books/1': () => ok({ book: { ...BOOKS[0], coverUrl: '/api/books/1/cover' } }),
            'DELETE /api/admin/books/1/cover': () => ok(null, 204),
        });
        const { container } = wrap(<BookEditor user={ADMIN} editId="1" />);
        await userEvent.click(await screen.findByRole('button', { name: eb.coverDelete }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.click(within(dialog).getByRole('button', { name: eb.coverDelete }));
        await waitFor(() => expect(calls('DELETE', /\/api\/admin\/books\/1\/cover$/)).toHaveLength(1));
        expect(await screen.findByText(eb.coverDeleted)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: eb.coverDelete })).not.toBeInTheDocument();
        expect(container.querySelector('img[src="/api/books/1/cover"]')).toBeNull();
    });

    test('edit: 404 COVER_NOT_FOUND clears the stale cover and says why', async () => {
        routeApi({
            'GET /api/admin/books/1': () => ok({ book: { ...BOOKS[0], coverUrl: '/api/books/1/cover' } }),
            'DELETE /api/admin/books/1/cover': () => fail(404, 'COVER_NOT_FOUND', 'หนังสือนี้ไม่มีรูปปก'),
        });
        wrap(<BookEditor user={ADMIN} editId="1" />);
        await userEvent.click(await screen.findByRole('button', { name: eb.coverDelete }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: eb.coverDelete }));
        expect(await screen.findByText('หนังสือนี้ไม่มีรูปปก')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: eb.coverDelete })).not.toBeInTheDocument();
    });

    test('edit: 404 shows not found with a way back', async () => {
        routeApi({ 'GET /api/admin/books/9': () => fail(404, 'BOOK_NOT_FOUND') });
        wrap(<BookEditor user={ADMIN} editId="9" />);
        expect(await screen.findByText(eb.notFound)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: eb.backToList })).toHaveAttribute('href', '/admin-dashboard/e-publication');
    });

    test('edit: 403 BOOK_FORBIDDEN looks like not found, with a way back and no retry', async () => {
        routeApi({ 'GET /api/admin/books/9': () => fail(403, 'BOOK_FORBIDDEN', 'ไม่มีสิทธิ์') });
        wrap(<BookEditor user={ADMIN} editId="9" />);
        expect(await screen.findByText(eb.notFound)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: eb.backToList })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: eb.retry })).not.toBeInTheDocument();
    });
});
