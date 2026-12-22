/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import MyCoursesView from './MyCoursesView';

const mockRouter = { refresh: jest.fn(), replace: jest.fn(), push: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/my-courses',
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const NOW = '2026-11-13T05:00:00.000Z';

const row = (over = {}) => ({
    id: 1,
    courseId: 50,
    title: 'Excel เพื่อการทำงาน',
    category: { id: 3, name: 'ทักษะสำนักงาน' },
    level: 'beginner',
    tab: 'learning',
    status: 'LEARNING',
    progress: 42,
    lessons: { total: 9, done: 3, next: { position: 4, title: 'IF ซ้อน' } },
    isMedia: false,
    coverUrl: null,
    estimatedMinutes: 60,
    hasCertificateOption: true,
    round: { name: 'รอบที่ 2' },
    window: { start: '2026-11-10T00:00:00.000Z', end: '2026-12-15T00:00:00.000Z' },
    enrolledAt: '2026-11-01T00:00:00.000Z',
    lastActivityAt: '2026-11-13T02:42:00.000Z',
    startedAt: '2026-11-02T00:00:00.000Z',
    completedAt: null,
    certificate: null,
    ...over,
});

const ROWS = [
    row(),
    row({ id: 2, courseId: 51, title: 'คอร์สสื่อ', isMedia: true, lessons: { total: 0, done: 0, next: null }, window: { start: null, end: '2026-11-19T00:00:00.000Z' } }),
    row({ id: 3, courseId: 53, title: 'PDPA ภาคปฏิบัติ', tab: 'completed', status: 'COMPLETED', progress: 100, completedAt: '2026-11-11T00:00:00.000Z', certificate: { code: 'cert_abc', issuedAt: '2026-11-11T00:00:00.000Z' } }),
    row({ id: 4, courseId: 47, title: 'PDPA สำหรับพนักงาน', tab: 'pending', status: 'PENDING', progress: 0 }),
    row({ id: 5, courseId: 52, title: 'Excel สรุปรายงาน', tab: 'cancelled', status: 'CANCELLED', progress: 0, lastActivityAt: null }),
];

function renderView(props = {}) {
    return render(
        <ToastProvider>
            <MyCoursesView rows={ROWS} initialTab="learning" initialSort="recent" now={NOW} {...props} />
        </ToastProvider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/my-courses');
});

describe('tabs', () => {
    test('shows counts for every tab and the learning rows first', () => {
        renderView();
        const tabs = screen.getAllByRole('tab');
        expect(tabs.map((tab) => tab.textContent)).toEqual(['กำลังเรียน(2)', 'จบแล้ว(1)', 'รออนุมัติ(1)', 'ยกเลิกแล้ว(1)']);
        expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByRole('heading', { name: 'Excel เพื่อการทำงาน' })).toBeInTheDocument();
    });

    test('switching tab updates the list and ?tab= without a server round trip', async () => {
        const user = userEvent.setup();
        renderView();
        await user.click(screen.getByRole('tab', { name: /จบแล้ว/ }));
        expect(window.location.search).toBe('?tab=completed');
        expect(screen.getByRole('heading', { name: 'PDPA ภาคปฏิบัติ' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ดูใบประกาศ/ })).toHaveAttribute('href', '/certificates/cert_abc');
        expect(mockRouter.refresh).not.toHaveBeenCalled();
        // Arrow keys move between tabs (roving focus).
        await user.keyboard('{ArrowRight}');
        expect(screen.getByRole('tab', { name: /รออนุมัติ/ })).toHaveAttribute('aria-selected', 'true');
        expect(window.location.search).toBe('?tab=pending');
    });

    test('opens on the tab from the URL', () => {
        renderView({ initialTab: 'cancelled' });
        expect(screen.getByRole('tab', { name: /ยกเลิกแล้ว/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('heading', { name: 'Excel สรุปรายงาน' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ไปหน้าคอร์ส Excel สรุปรายงาน/ })).toHaveAttribute('href', '/courses/52');
        expect(screen.queryByRole('button', { name: /ตัวเลือกเพิ่มเติม/ })).not.toBeInTheDocument();
    });

    test.each([
        ['learning', 'ยังไม่มีคอร์สที่กำลังเรียน', 'ดูคอร์สทั้งหมด'],
        ['completed', 'ยังไม่มีคอร์สที่เรียนจบ', 'ไปเรียนต่อ'],
        ['pending', 'ไม่มีคอร์สที่รออนุมัติ', 'ดูคอร์สทั้งหมด'],
        ['cancelled', 'ไม่มีคอร์สที่ยกเลิก', 'ดูคอร์สทั้งหมด'],
    ])('empty state for %s', (tab, title, action) => {
        renderView({ rows: [], initialTab: tab });
        expect(screen.getByText(title)).toBeInTheDocument();
        expect(screen.getByText(action)).toBeInTheDocument();
        expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('(0)');
    });

    test('"ไปเรียนต่อ" on the empty completed tab switches to learning', async () => {
        const user = userEvent.setup();
        renderView({ rows: [row()], initialTab: 'completed' });
        await user.click(screen.getByRole('button', { name: 'ไปเรียนต่อ' }));
        expect(screen.getByRole('tab', { name: /กำลังเรียน/ })).toHaveAttribute('aria-selected', 'true');
    });

    test('load error shows the red box with retry, not the empty state', async () => {
        const user = userEvent.setup();
        renderView({ rows: [], loadError: true });
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดคอร์สของคุณไม่สำเร็จ');
        expect(screen.queryByText('ยังไม่มีคอร์สที่กำลังเรียน')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(mockRouter.refresh).toHaveBeenCalled();
    });
});

describe('rows', () => {
    test('continue goes to /learn or /play; urgent round end is flagged', () => {
        renderView();
        expect(screen.getByRole('link', { name: 'เรียนต่อ Excel เพื่อการทำงาน' })).toHaveAttribute('href', '/courses/50/learn');
        expect(screen.getByRole('link', { name: 'เรียนต่อ คอร์สสื่อ' })).toHaveAttribute('href', '/courses/51/play');
        expect(screen.getByText('เหลือ 6 วัน')).toBeInTheDocument();
        expect(screen.getByText('42% · คลิป 4 จาก 9')).toBeInTheDocument();
        expect(screen.getByText('รอบที่ 2 · 10 พ.ย. – 15 ธ.ค. 2569')).toBeInTheDocument();
        expect(screen.getAllByText('เรียนล่าสุด วันนี้ 09:42')).toHaveLength(2);
    });

    test('row menu by keyboard: learning row offers course, results, cancel', async () => {
        const user = userEvent.setup();
        renderView();
        const kebab = screen.getByRole('button', { name: 'ตัวเลือกเพิ่มเติม Excel เพื่อการทำงาน' });
        kebab.focus();
        await user.keyboard('{Enter}');
        const menu = screen.getByRole('menu');
        expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['ไปหน้าคอร์ส', 'ดูผลแบบทดสอบ', 'ยกเลิกลงทะเบียน']);
        expect(within(menu).getAllByRole('menuitem')[0]).toHaveFocus();
        await user.keyboard('{ArrowDown}{Enter}');
        expect(mockRouter.push).toHaveBeenCalledWith('/courses/50/report');
        expect(kebab).toHaveFocus();
    });

    test('completed row menu has no cancel; pending row has only withdraw', async () => {
        const user = userEvent.setup();
        renderView({ initialTab: 'completed' });
        await user.click(screen.getByRole('button', { name: 'ตัวเลือกเพิ่มเติม PDPA ภาคปฏิบัติ' }));
        expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['ทบทวนคลิป', 'ไปหน้าคอร์ส', 'ดูผลแบบทดสอบ']);
        await user.keyboard('{Escape}');
        await user.click(screen.getByRole('tab', { name: /รออนุมัติ/ }));
        expect(screen.getByRole('button', { name: 'ยกเลิกคำขอ PDPA สำหรับพนักงาน' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /ตัวเลือกเพิ่มเติม/ })).not.toBeInTheDocument();
    });
});

describe('cancel enrolment (B2.4)', () => {
    async function openCancel(user) {
        await user.click(screen.getByRole('button', { name: 'ตัวเลือกเพิ่มเติม Excel เพื่อการทำงาน' }));
        await user.click(screen.getByRole('menuitem', { name: 'ยกเลิกลงทะเบียน' }));
        return screen.getByRole('dialog');
    }

    test('lists the consequences; closing does not call the API', async () => {
        const user = userEvent.setup();
        renderView();
        const dialog = await openCancel(user);
        expect(dialog).toHaveTextContent('ยกเลิกการลงทะเบียนคอร์สนี้');
        expect(dialog).toHaveTextContent('Excel เพื่อการทำงาน');
        expect(dialog).toHaveTextContent('รอบที่ 2');
        expect(dialog).toHaveTextContent('3 จาก 9 คลิป (42%)');
        expect(dialog).toHaveTextContent('ความคืบหน้าและผลแบบทดสอบของคอร์สนี้จะถูกลบ');
        expect(within(dialog).getByRole('button', { name: 'ไม่ยกเลิก' })).toHaveFocus();
        await user.click(within(dialog).getByRole('button', { name: 'ไม่ยกเลิก' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(apiFetch).not.toHaveBeenCalled();
    });

    test('success: POST once (double click locked), toast, row moves to ยกเลิกแล้ว, server refresh', async () => {
        const user = userEvent.setup();
        let resolve;
        apiFetch.mockImplementation(() => new Promise((r) => { resolve = r; }));
        renderView();
        const dialog = await openCancel(user);
        const confirm = within(dialog).getByRole('button', { name: 'ยกเลิกลงทะเบียน' });
        await user.click(confirm);
        await user.click(confirm);
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch).toHaveBeenCalledWith('/api/enrollments/1/cancel', { method: 'POST' });
        await act(async () => resolve({ ok: true, status: 200, data: { success: true } }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByText('ยกเลิกการลงทะเบียนแล้ว')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /กำลังเรียน/ })).toHaveTextContent('(1)');
        expect(screen.getByRole('tab', { name: /ยกเลิกแล้ว/ })).toHaveTextContent('(2)');
        expect(mockRouter.refresh).toHaveBeenCalled();
    });

    test.each([
        [{ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'x' } }, 'บัญชีนี้ยกเลิกการลงทะเบียนนี้ไม่ได้', false],
        [{ ok: false, status: 404, error: { code: 'ENROLLMENT_NOT_FOUND', message: 'ไม่พบการลงทะเบียน' } }, 'ไม่พบการลงทะเบียนนี้ รีเฟรชหน้าแล้วลองใหม่', true],
        [{ ok: false, status: 401, error: { code: 'UNAUTHORIZED', message: 'x' } }, 'เซสชันหมดอายุ เข้าสู่ระบบใหม่แล้วลองอีกครั้ง', false],
        [{ ok: false, status: 500, error: { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง ลองใหม่อีกครั้ง' } }, 'ระบบขัดข้อง ลองใหม่อีกครั้ง', false],
    ])('failure %#: toast with the right text, row stays', async (result, message, refresh) => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue(result);
        renderView();
        const dialog = await openCancel(user);
        await user.click(within(dialog).getByRole('button', { name: 'ยกเลิกลงทะเบียน' }));
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /กำลังเรียน/ })).toHaveTextContent('(2)');
        expect(mockRouter.refresh).toHaveBeenCalledTimes(refresh ? 1 : 0);
    });

    test('withdraw a pending request uses the request wording', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { success: true } });
        renderView({ initialTab: 'pending' });
        await user.click(screen.getByRole('button', { name: 'ยกเลิกคำขอ PDPA สำหรับพนักงาน' }));
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('ยกเลิกคำขอลงทะเบียน');
        expect(dialog).not.toHaveTextContent('ความคืบหน้า');
        await user.click(within(dialog).getByRole('button', { name: 'ยกเลิกคำขอ' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/enrollments/4/cancel', { method: 'POST' });
        expect(await screen.findByText('ยกเลิกคำขอแล้ว')).toBeInTheDocument();
        expect(screen.getByText('ไม่มีคอร์สที่รออนุมัติ')).toBeInTheDocument();
    });
});
