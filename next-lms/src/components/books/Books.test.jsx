/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import BookShelf from './BookShelf';
import BookReader from './BookReader';
import { FIT, clampPage, parseShelfQuery, percentOf, readingState, relativeZoom, shelfRows, stepZoom, whenText, zoomLabel, zoomScale } from './model';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn(), refresh: jest.fn() }),
    usePathname: () => '/books',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const mockDoc = {
    numPages: 12,
    getPage: jest.fn(() => Promise.resolve({ getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve(), cancel: jest.fn() }) })),
    getOutline: jest.fn(() => Promise.resolve([])),
};
jest.mock('./pdf', () => ({
    openPdf: jest.fn(() => Promise.resolve({ promise: Promise.resolve(mockDoc), destroy: jest.fn() })),
    readOutline: jest.fn(() => Promise.resolve([{ title: 'บทนำ', page: 1, depth: 0 }, { title: 'บทที่ 2', page: 5, depth: 0 }])),
}));

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message } });
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

const BOOKS = [
    { id: 1, title: 'คู่มือความปลอดภัย', author: 'ทีมความปลอดภัย', pageCount: 120, createdAt: '2026-10-01', updatedAt: '2026-10-01', progress: { lastPage: 40, updatedAt: '2026-11-13T13:14:00Z' } },
    { id: 2, title: 'สเปรดชีตสำหรับงานสำนักงาน', author: 'ฝ่ายสารสนเทศ', pageCount: 80, createdAt: '2026-11-01', updatedAt: '2026-11-01', progress: null },
    { id: 3, title: 'นโยบาย PDPA', author: 'ฝ่ายกฎหมาย', pageCount: 30, createdAt: '2026-09-01', updatedAt: '2026-09-01', progress: { lastPage: 30, updatedAt: '2026-11-10T03:00:00Z' } },
];

beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = () => ({});
});
beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/books');
});

describe('model', () => {
    test('reading state, percent and the shelf filters / sorts', () => {
        expect(readingState(BOOKS[0])).toEqual({ state: 'reading', percent: 33, page: 40 });
        expect(readingState(BOOKS[1]).state).toBe('unread');
        expect(readingState(BOOKS[2])).toEqual({ state: 'finished', percent: 100, page: 30 });
        expect(shelfRows(BOOKS, { filter: 'reading' }).map((r) => r.id)).toEqual([1]);
        expect(shelfRows(BOOKS, { filter: 'finished' }).map((r) => r.id)).toEqual([3]);
        expect(shelfRows(BOOKS, { sort: 'recent' }).map((r) => r.id)).toEqual([1, 3, 2]);
        expect(shelfRows(BOOKS, { sort: 'added' }).map((r) => r.id)).toEqual([2, 1, 3]);
        expect(parseShelfQuery({ filter: 'weird', sort: 'title', q: ' a ' })).toEqual({ q: 'a', filter: 'all', sort: 'title' });
    });
    test('page clamp, percent, zoom steps and labels', () => {
        expect(clampPage('7', 10)).toBe(7);
        expect(clampPage('130', 128)).toBeNull();
        expect(clampPage('0', 10)).toBeNull();
        expect(clampPage('2.5', 10)).toBeNull();
        expect(percentOf(42, 128)).toBe(33);
        expect(stepZoom(1, 1)).toBe(1.25);
        expect(stepZoom(1, -1)).toBe(0.75);
        expect(stepZoom(2, 1)).toBe(2);
        const fit = { base: 0.8, width: 1.6 };
        expect(zoomLabel(1, fit)).toBe('100%');
        expect(zoomLabel(FIT, fit)).toBe('200%');
        expect(relativeZoom(FIT, fit)).toBe(2);
        expect(zoomScale(1.25, fit)).toBeCloseTo(1);
    });
    test('last-read wording', () => {
        const now = new Date('2026-11-14T05:00:00Z');
        expect(whenText('2026-11-14T02:41:00Z', now)).toBe('วันนี้ 09:41');
        expect(whenText('2026-11-13T13:14:00Z', now)).toBe('เมื่อวาน 20:14');
        expect(whenText('bad', now)).toBe('');
    });
});

describe('BookShelf', () => {
    test('lists books with their reading state; chips filter and go into the URL', async () => {
        apiFetch.mockImplementation(() => ok({ items: BOOKS, total: 3 }));
        wrap(<BookShelf initial={parseShelfQuery({})} />);
        const list = await screen.findByRole('list', { name: 'ชั้นหนังสือ' });
        expect(within(list).getAllByRole('link')).toHaveLength(3);
        expect(within(list).getByText('33%')).toBeInTheDocument();
        expect(within(list).getByText('ยังไม่ได้เริ่มอ่าน')).toBeInTheDocument();
        expect(within(list).getByText('อ่านจบแล้ว')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'กำลังอ่าน' }));
        expect(within(screen.getByRole('list', { name: 'ชั้นหนังสือ' })).getAllByRole('link')).toHaveLength(1);
        await waitFor(() => expect(window.location.search).toBe('?filter=reading'));
    });

    test('a book in progress asks to resume (L7.3); start over goes to page 1', async () => {
        jest.useFakeTimers({ now: Date.parse('2026-11-14T05:00:00Z') });
        try {
            const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
            apiFetch.mockImplementation(() => ok({ items: BOOKS, total: 3 }));
            wrap(<BookShelf initial={parseShelfQuery({})} />);
            const list = await screen.findByRole('list', { name: 'ชั้นหนังสือ' });
            await user.click(within(list).getByRole('link', { name: /คู่มือความปลอดภัย/ }));
            const dialog = await screen.findByRole('dialog', { name: 'อ่านต่อจากหน้า 40?' });
            expect(within(dialog).getByText('อ่านล่าสุดเมื่อวาน 20:14', { exact: false })).toBeInTheDocument();
            await user.click(within(dialog).getByRole('button', { name: 'อ่านต่อหน้า 40' }));
            expect(mockPush).toHaveBeenCalledWith('/books/1?page=40');
            await user.click(within(list).getByRole('link', { name: /คู่มือความปลอดภัย/ }));
            const reopened = await screen.findByRole('dialog', { name: 'อ่านต่อจากหน้า 40?' });
            await user.click(within(reopened).getByRole('button', { name: 'เริ่มจากหน้าแรก' }));
            expect(mockPush).toHaveBeenLastCalledWith('/books/1?page=1');
        } finally {
            jest.useRealTimers();
        }
    });

    test('empty, no-results and error states', async () => {
        apiFetch.mockImplementation(() => ok({ items: [], total: 0 }));
        const first = wrap(<BookShelf initial={parseShelfQuery({})} />);
        expect(await screen.findByText('ยังไม่มีหนังสือในชั้นหนังสือ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูคอร์สทั้งหมด' })).toHaveAttribute('href', '/courses');
        first.unmount();

        const second = wrap(<BookShelf initial={parseShelfQuery({ q: 'ความปลอดภัย' })} />);
        expect(await screen.findByText('ไม่พบหนังสือที่ตรงกับ “ความปลอดภัย”')).toBeInTheDocument();
        second.unmount();

        apiFetch.mockImplementation(() => fail(500, 'BOOKS_FAILED', 'ระบบหนังสือขัดข้อง'));
        wrap(<BookShelf initial={parseShelfQuery({})} />);
        expect(await screen.findByText('โหลดชั้นหนังสือไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByText('ระบบหนังสือขัดข้อง')).toBeInTheDocument();
        apiFetch.mockImplementation(() => ok({ items: BOOKS, total: 3 }));
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByRole('list', { name: 'ชั้นหนังสือ' })).toBeInTheDocument();
    });
});

describe('BookReader', () => {
    const detail = { book: { id: 1, title: 'คู่มือความปลอดภัย', pageCount: 12 }, progress: { lastPage: 3 }, bookmarks: [{ page: 5, note: null }], toc: [] };

    test('opens at the saved page; bookmarks toggle with a toast; go-to validates', async () => {
        apiFetch.mockImplementation((path, options = {}) => {
            if (path === '/api/books/1' && !options.method) return ok(detail);
            if (path === '/api/books/1/bookmarks' && options.method === 'POST') return ok({ bookmark: { page: 3, note: null } }, 201);
            if (path.startsWith('/api/books/1/bookmarks/') && options.method === 'DELETE') return ok(null, 204);
            return ok({ progress: { lastPage: 3 } });
        });
        wrap(<BookReader bookId={1} initialPage={null} />);
        expect(await screen.findByRole('button', { name: 'หน้า 3 จาก 12' })).toBeInTheDocument();
        expect(screen.getByText('อ่านแล้ว 25%')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'บุ๊กมาร์กหน้านี้' }));
        expect(await screen.findByText('เพิ่มบุ๊กมาร์กหน้า 3 แล้ว')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เอาบุ๊กมาร์กหน้านี้ออก' })).toHaveAttribute('aria-pressed', 'true');

        await userEvent.click(screen.getByRole('button', { name: 'หน้า 3 จาก 12' }));
        const input = screen.getByRole('textbox', { name: 'ไปยังหน้า' });
        await userEvent.clear(input);
        await userEvent.type(input, '130');
        expect(screen.getByText('ใส่เลขหน้า 1–12')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ไปที่หน้านี้' })).toBeDisabled();
        await userEvent.clear(input);
        await userEvent.type(input, '7{Enter}');
        expect(await screen.findByRole('button', { name: 'หน้า 7 จาก 12' })).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'สารบัญและบุ๊กมาร์ก' }));
        expect(await screen.findByRole('button', { name: /บทที่ 2/ })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('tab', { name: 'บุ๊กมาร์ก (2)' }));
        await userEvent.click(screen.getByRole('button', { name: 'ลบบุ๊กมาร์กหน้า 5' }));
        expect(await screen.findByText('ลบบุ๊กมาร์กหน้า 5 แล้ว')).toBeInTheDocument();
    });

    test('a book this learner cannot open shows the L8.7 state with the server message', async () => {
        apiFetch.mockImplementation(() => fail(403, 'BOOK_FORBIDDEN', 'คุณไม่มีสิทธิ์อ่านหนังสือเล่มนี้'));
        wrap(<BookReader bookId={9} initialPage={null} />);
        expect(await screen.findByText('เปิดไฟล์ไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByText('คุณไม่มีสิทธิ์อ่านหนังสือเล่มนี้')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับชั้นหนังสือ' })).toHaveAttribute('href', '/books');
        await act(async () => {});
    });

    test('saves progress once the page settles', async () => {
        jest.useFakeTimers({ advanceTimers: true });
        try {
            apiFetch.mockImplementation((path, options = {}) => (options.method === 'PUT' ? ok({ progress: { lastPage: 4 } }) : ok(detail)));
            wrap(<BookReader bookId={1} initialPage={4} />);
            await screen.findByRole('button', { name: 'หน้า 4 จาก 12' });
            await act(async () => {
                jest.advanceTimersByTime(1600);
            });
            await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/books/1/progress', { method: 'PUT', body: { page: 4 } }));
        } finally {
            jest.useRealTimers();
        }
    });
});
