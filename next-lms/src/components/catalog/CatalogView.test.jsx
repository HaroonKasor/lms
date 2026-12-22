/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

const router = { replace: jest.fn(), push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => router,
    usePathname: () => '/courses',
}));

import CatalogView, { SEARCH_DEBOUNCE_MS } from './CatalogView';
import { CatalogPageSkeleton, ResultsSkeleton } from './Skeletons';
import { buildCatalog } from './catalogData';
import { parseCatalogQuery } from './query';

const office = { id: 3, name: 'ทักษะสำนักงาน', slug: 'office' };
const law = { id: 4, name: 'กฎหมาย', slug: 'law' };
const card = (id, title, extra = {}) => ({
    id,
    title,
    description: '',
    category: office,
    level: 'beginner',
    format: 'video',
    free: true,
    instructors: [],
    coverUrl: null,
    estimatedMinutes: 60,
    enrollmentCount: id,
    ...extra,
});
const CARDS = [card(1, 'Excel เพื่อการทำงาน'), card(2, 'PDPA ภาคปฏิบัติ', { category: law, level: 'intermediate' }), card(3, 'Google Sheets')];

function setup(params = {}, cards = CARDS) {
    const data = buildCatalog(cards, parseCatalogQuery(params));
    return render(<CatalogView query={data.query} data={data} error={null} />);
}

beforeEach(() => {
    router.replace.mockReset();
    router.push.mockReset();
    router.refresh.mockReset();
});

describe('list states', () => {
    it('data: a card per course, the count and the sort', () => {
        setup();
        expect(screen.getByRole('heading', { level: 1, name: 'คอร์สทั้งหมด' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'แสดง 3 คอร์ส' })).toBeInTheDocument();
        const results = screen.getByRole('region', { name: 'ผลการค้นหาคอร์ส' });
        expect(within(results).getAllByRole('link', { name: /Excel|PDPA|Google/ })).toHaveLength(3);
        expect(screen.getByRole('combobox', { name: 'เรียงตาม' })).toHaveTextContent('ยอดนิยม');
    });

    it('loading: skeleton cards, announced as busy', () => {
        const { unmount } = render(<ResultsSkeleton />);
        expect(screen.getByRole('status', { name: 'กำลังโหลดคอร์ส' })).toHaveAttribute('aria-busy', 'true');
        unmount();
        render(<CatalogPageSkeleton />);
        expect(screen.getByRole('heading', { name: 'คอร์สทั้งหมด' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('empty catalogue: "no courses yet", not the filter message', () => {
        setup({}, []);
        expect(screen.getByText('ยังไม่มีคอร์สที่เปิดให้เรียน')).toBeInTheDocument();
        expect(screen.queryByText('ไม่พบคอร์สที่ตรงกับตัวกรองนี้')).not.toBeInTheDocument();
    });

    it('filtered-empty (B1.1b): clear-all, category suggestions and popular courses', () => {
        setup({ q: 'zzzz', level: 'advanced' });
        expect(screen.getByRole('heading', { level: 2, name: 'พบ 0 คอร์ส สำหรับ "zzzz"' })).toBeInTheDocument();
        expect(screen.getByText('ไม่พบคอร์สที่ตรงกับตัวกรองนี้')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กฎหมาย' })).toHaveAttribute('href', '/courses?category=4');
        expect(screen.getByRole('heading', { name: 'คอร์สที่ผู้เรียนส่วนใหญ่เริ่มต้น' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ล้างตัวกรองทั้งหมด' }));
        expect(router.replace).toHaveBeenLastCalledWith('/courses', { scroll: false });
        expect(screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' })).toHaveValue('');
    });

    it('error: red box with a retry that refreshes the route', () => {
        render(<CatalogView query={parseCatalogQuery({})} data={null} error={{ code: 'INTERNAL_ERROR' }} />);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดรายการคอร์สไม่สำเร็จ');
        fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(router.refresh).toHaveBeenCalled();
    });
});

describe('filters write the URL', () => {
    it('level radio, category chip, sort and chip removal', () => {
        setup({ level: 'beginner' });
        expect(screen.getByRole('button', { name: 'นำตัวกรอง ระดับ: เริ่มต้น ออก' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('radio', { name: /^ปานกลาง/ }));
        expect(router.replace).toHaveBeenLastCalledWith('/courses?level=intermediate', { scroll: false });

        const chips = screen.getByRole('group', { name: 'หมวดหมู่' });
        fireEvent.click(within(chips).getByRole('button', { name: 'กฎหมาย' }));
        expect(router.replace).toHaveBeenLastCalledWith(expect.stringContaining('category=4'), { scroll: false });

        fireEvent.click(screen.getByRole('combobox', { name: 'เรียงตาม' }));
        fireEvent.click(screen.getByRole('option', { name: 'ชื่อคอร์ส ก–ฮ' }));
        expect(router.replace).toHaveBeenLastCalledWith(expect.stringContaining('sort=title'), { scroll: false });
    });

    it('search waits for a pause before navigating (no request per keystroke)', () => {
        jest.useFakeTimers();
        try {
            setup();
            const box = screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' });
            fireEvent.change(box, { target: { value: 'E' } });
            fireEvent.change(box, { target: { value: 'Ex' } });
            fireEvent.change(box, { target: { value: 'Excel' } });
            act(() => jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 50));
            expect(router.replace).not.toHaveBeenCalled();
            act(() => jest.advanceTimersByTime(100));
            expect(router.replace).toHaveBeenCalledTimes(1);
            expect(router.replace).toHaveBeenCalledWith('/courses?q=Excel', { scroll: false });
        } finally {
            jest.useRealTimers();
        }
    });

    it('Enter searches at once and the input keeps at most 100 characters', () => {
        setup();
        const box = screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' });
        expect(box).toHaveAttribute('maxLength', '100');
        fireEvent.change(box, { target: { value: '  PDPA  ' } });
        fireEvent.submit(box.closest('form'));
        expect(router.replace).toHaveBeenCalledWith('/courses?q=PDPA', { scroll: false });
    });
});

describe('phone filter drawer', () => {
    it('applies the draft only on "ใช้ตัวกรอง"', () => {
        setup();
        fireEvent.click(screen.getByRole('button', { name: 'ตัวกรอง' }));
        const dialog = screen.getByRole('dialog', { name: 'ตัวกรอง' });
        fireEvent.click(within(dialog).getByRole('radio', { name: /^เริ่มต้น/ }));
        fireEvent.click(within(dialog).getByRole('checkbox', { name: /กฎหมาย/ }));
        fireEvent.click(within(dialog).getByRole('switch'));
        expect(router.replace).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole('button', { name: 'ใช้ตัวกรอง' }));
        expect(router.replace).toHaveBeenCalledWith('/courses?category=4&level=beginner&free=true', { scroll: false });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('clears the filters but keeps the search text', () => {
        setup({ q: 'Excel', level: 'beginner', category: '3' });
        fireEvent.click(screen.getByRole('button', { name: 'ตัวกรอง (2)' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ล้างตัวกรอง' }));
        expect(router.replace).toHaveBeenCalledWith('/courses?q=Excel', { scroll: false });
    });

    it('closes on Escape without changing the URL', () => {
        setup();
        fireEvent.click(screen.getByRole('button', { name: 'ตัวกรอง' }));
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(router.replace).not.toHaveBeenCalled();
    });
});

describe('untrusted text', () => {
    it('renders course titles and the query as text, never as HTML', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        setup({ q: '' }, [card(9, evil, { category: { id: 7, name: '<b>cat</b>', slug: 'c' } })]);
        expect(screen.getByText(evil)).toBeInTheDocument();
        expect(document.querySelector('img[onerror]')).toBeNull();
        expect(document.querySelector('b')).toBeNull();
        expect(window.__pwned).toBeUndefined();
    });
});
