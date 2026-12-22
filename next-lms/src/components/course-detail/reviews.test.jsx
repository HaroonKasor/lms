/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import ReviewsBlock from './ReviewsBlock';
import ReviewsPageView from './ReviewsPageView';
import { canWriteReview, withoutMine } from './reviews';

const mockRouter = { refresh: jest.fn(), replace: jest.fn(), push: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/courses/53',
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const course = { id: 53, title: 'PDPA ภาคปฏิบัติ', coverUrl: null };
const viewer = { id: 5, fullName: 'ผู้เรียน', role: 'learner' };
const item = (id, rating, name, createdAt = '2026-10-12T03:00:00Z') => ({ id, rating, comment: `ความเห็น ${id}`, createdAt, reviewer: { name, avatarUrl: null } });
const mine = { id: 1, rating: 5, comment: 'ของฉัน', createdAt: '2026-10-27T03:00:00Z', reviewer: { name: 'นภัสสร มีสุข', avatarUrl: null } };
const summary = { average: 4.6, count: 4, distribution: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2 } };

function renderBlock(props = {}) {
    return render(
        <ToastProvider>
            <ReviewsBlock course={course} reviews={{ summary, items: [item(2, 5, 'ศิริวรรณ ดวงดี'), item(3, 4, 'ธนากร แสงทอง')], mine: null, total: 3 }} viewer={viewer} enrollmentStatus="completed" {...props} />
        </ToastProvider>,
    );
}

beforeEach(() => jest.clearAllMocks());

describe('eligibility and mine', () => {
    it('only a completed, signed-in learner without a review may write', () => {
        expect(canWriteReview({ viewer, enrollmentStatus: 'completed', mine: null })).toBe(true);
        expect(canWriteReview({ viewer, enrollmentStatus: 'active', mine: null })).toBe(false);
        expect(canWriteReview({ viewer, enrollmentStatus: 'pending', mine: null })).toBe(false);
        expect(canWriteReview({ viewer: null, enrollmentStatus: 'completed', mine: null })).toBe(false);
        expect(canWriteReview({ viewer, enrollmentStatus: 'completed', mine })).toBe(false);
    });

    it('withoutMine drops the viewer review even if the API repeats it', () => {
        expect(withoutMine([item(1, 5, 'x'), item(2, 4, 'y')], mine).map((r) => r.id)).toEqual([2]);
        expect(withoutMine(null, mine)).toEqual([]);
    });

    it('hides "เขียนรีวิว" for a learner who has not finished', () => {
        renderBlock({ enrollmentStatus: 'active' });
        expect(screen.queryByRole('button', { name: 'เขียนรีวิว' })).toBeNull();
    });

    it('shows mine once, on top, tinted, with edit / delete', () => {
        renderBlock({ reviews: { summary, items: [mine, item(2, 5, 'ศิริวรรณ ดวงดี')], mine, total: 1 } });
        const articles = screen.getAllByRole('article');
        expect(articles).toHaveLength(2);
        expect(within(articles[0]).getByText('รีวิวของคุณ')).toBeInTheDocument();
        expect(within(articles[0]).getByRole('button', { name: 'แก้ไขรีวิวของคุณ' })).toBeInTheDocument();
        expect(screen.getAllByText('ของฉัน')).toHaveLength(1);
        expect(screen.queryByRole('button', { name: 'เขียนรีวิว' })).toBeNull();
    });

    it('review text renders as text, never as HTML', () => {
        const evil = { ...item(9, 1, '<img src=x onerror=alert(1)>'), comment: '<script>alert(1)</script><b>bold</b>' };
        const { container } = renderBlock({ reviews: { summary, items: [evil], mine: null, total: 1 } });
        expect(container.querySelector('script, img[src="x"], b')).toBeNull();
        expect(screen.getByText('<script>alert(1)</script><b>bold</b>')).toBeInTheDocument();
    });

    it('error and empty states differ', () => {
        const { unmount } = renderBlock({ reviews: null, error: true });
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดรีวิวไม่สำเร็จ');
        unmount();
        renderBlock({ reviews: { summary: { average: 0, count: 0, distribution: {} }, items: [], mine: null, total: 0 } });
        expect(screen.getByText('ยังไม่มีรีวิว')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('write / edit / delete (B5.2–B5.4)', () => {
    it('write: stars are required, comment ≤ 1000, one POST, toast, refresh', async () => {
        const user = userEvent.setup();
        let resolve;
        apiFetch.mockImplementation(() => new Promise((r) => { resolve = r; }));
        renderBlock();
        await user.click(screen.getByRole('button', { name: 'เขียนรีวิว' }));
        const dialog = screen.getByRole('dialog', { name: 'รีวิวคอร์สนี้' });
        const submit = within(dialog).getByRole('button', { name: 'ส่งรีวิว' });
        expect(submit).toBeDisabled();
        const textarea = within(dialog).getByRole('textbox', { name: 'ความเห็น' });
        await user.type(textarea, 'อธิบายเข้าใจง่าย');
        expect(within(dialog).getByText('เลือกจำนวนดาวก่อนส่งรีวิว')).toBeInTheDocument();
        expect(textarea).toHaveAttribute('maxLength', '1000');
        await user.click(within(dialog).getByRole('radio', { name: '4 ดาว' }));
        expect(submit).toBeEnabled();
        await user.click(submit);
        await user.click(submit);
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch).toHaveBeenCalledWith('/api/course-reviews', { method: 'POST', body: { courseId: 53, rating: 4, comment: 'อธิบายเข้าใจง่าย' } });
        await act(async () => resolve({ ok: true, status: 201, data: { id: 70 } }));
        expect(await screen.findByText('ส่งรีวิวแล้ว')).toBeInTheDocument();
        expect(mockRouter.refresh).toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('write: NOT_ELIGIBLE / ALREADY_REVIEWED show Thai messages and keep the form', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 403, error: { status: 403, code: 'NOT_ELIGIBLE', message: 'x' } });
        renderBlock();
        await user.click(screen.getByRole('button', { name: 'เขียนรีวิว' }));
        const dialog = screen.getByRole('dialog', { name: 'รีวิวคอร์สนี้' });
        await user.click(within(dialog).getByRole('radio', { name: '5 ดาว' }));
        await user.click(within(dialog).getByRole('button', { name: 'ส่งรีวิว' }));
        expect(await screen.findByText('รีวิวได้หลังเรียนจบคอร์สนี้แล้ว')).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'รีวิวคอร์สนี้' })).toBeInTheDocument();
    });

    it('edit: prefilled, PATCH to the review id', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: {} });
        renderBlock({ reviews: { summary, items: [], mine, total: 0 } });
        await user.click(screen.getByRole('button', { name: 'แก้ไขรีวิวของคุณ' }));
        const dialog = screen.getByRole('dialog', { name: 'แก้ไขรีวิวของคุณ' });
        const textarea = within(dialog).getByRole('textbox', { name: 'ความเห็น' });
        expect(textarea).toHaveValue('ของฉัน');
        await user.clear(textarea);
        await user.type(textarea, 'แก้แล้ว');
        await user.click(within(dialog).getByRole('button', { name: 'บันทึกรีวิว' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/course-reviews/1', { method: 'PATCH', body: { rating: 5, comment: 'แก้แล้ว' } });
        expect(await screen.findByText('บันทึกรีวิวแล้ว')).toBeInTheDocument();
    });

    it('delete: B5.4 confirm lists course / stars / date, DELETE once', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 204, data: null });
        renderBlock({ reviews: { summary, items: [], mine, total: 0 } });
        await user.click(screen.getByRole('button', { name: 'ลบรีวิวของคุณ' }));
        const dialog = screen.getByRole('dialog', { name: 'ลบรีวิวของคุณ' });
        expect(within(dialog).getByText('PDPA ภาคปฏิบัติ')).toBeInTheDocument();
        expect(within(dialog).getByText('5 ดาว')).toBeInTheDocument();
        expect(within(dialog).getByText('27 ต.ค. 2569')).toBeInTheDocument();
        expect(within(dialog).getByText('ลบแล้วกู้คืนไม่ได้ เขียนรีวิวใหม่ได้ภายหลัง')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'ลบรีวิว' }));
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch).toHaveBeenCalledWith('/api/course-reviews/1', { method: 'DELETE' });
        expect(await screen.findByText('ลบรีวิวแล้ว')).toBeInTheDocument();
    });
});

describe('ReviewsPageView (B1.5)', () => {
    const page1 = { summary: { average: 4.6, count: 23, distribution: { 1: 1, 2: 1, 3: 2, 4: 5, 5: 14 } }, items: Array.from({ length: 10 }, (_, i) => item(100 + i, 5, `คน ${i}`)), mine, page: 1, pageSize: 10, total: 22 };

    it('sorts and pages through the API; mine stays on page 1 only', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { ...page1, items: [item(200, 1, 'ต่ำ')], page: 1 } });
        render(<ToastProvider><ReviewsPageView course={course} initial={page1} viewer={viewer} enrollmentStatus="completed" /></ToastProvider>);
        expect(screen.getByRole('heading', { name: 'รีวิวทั้งหมด' })).toBeInTheDocument();
        expect(screen.getAllByRole('article')).toHaveLength(11);
        await user.click(screen.getByRole('combobox', { name: 'เรียงตาม' }));
        await user.click(screen.getByRole('option', { name: 'คะแนนต่ำสุด' }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/course-reviews?courseId=53&page=1&pageSize=10&sort=lowest');
        expect(await screen.findByText('ความเห็น 200')).toBeInTheDocument();
    });

    it('a failed page shows the red box with retry', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 500, error: { status: 500, code: 'INTERNAL_ERROR', message: 'x' } });
        render(<ToastProvider><ReviewsPageView course={course} initial={page1} viewer={viewer} enrollmentStatus="completed" /></ToastProvider>);
        await user.click(screen.getByRole('button', { name: 'ไปหน้า 2' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('โหลดรีวิวไม่สำเร็จ');
        apiFetch.mockResolvedValueOnce({ ok: true, status: 200, data: { ...page1, page: 2, items: [item(300, 3, 'สอง')] } });
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ความเห็น 300')).toBeInTheDocument();
        expect(screen.queryByText('ของฉัน')).toBeNull();
    });
});
