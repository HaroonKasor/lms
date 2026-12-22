/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { fireEvent, render, screen, within } from '@testing-library/react';

const router = { replace: jest.fn(), push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => router,
    usePathname: () => '/search',
}));

import SearchView from './SearchView';
import { SearchPageSkeleton } from './Skeletons';

const course = (id, title) => ({
    id,
    title,
    description: '',
    category: { id: 3, name: 'ทักษะสำนักงาน' },
    level: 'beginner',
    format: 'video',
    free: true,
    instructors: [],
    coverUrl: null,
    estimatedMinutes: 60,
    enrollmentCount: 2,
});

function results(overrides = {}) {
    const data = {
        q: 'excel',
        type: 'all',
        counts: { courses: 2, paths: 1, instructors: 1 },
        total: 4,
        courses: [course(1, 'Excel เพื่อการทำงาน'), course(2, 'Excel สรุปรายงาน')],
        paths: [{ id: 5, title: 'เส้นทาง Excel', summary: 'ทำรายงานเป็น', level: 'beginner', courseCount: 4 }],
        instructors: [{ id: 9, name: 'ครูเอ', headline: 'Excel MVP', avatarUrl: null }],
        suggestions: [],
        ...overrides,
    };
    return { kind: 'results', data };
}

beforeEach(() => {
    router.replace.mockReset();
    router.push.mockReset();
    router.refresh.mockReset();
});

describe('grouped results (B10.1)', () => {
    it('shows the total, type chips with counts and one section per group', () => {
        render(<SearchView query={{ q: 'excel', type: 'all' }} result={results()} />);
        expect(screen.getByRole('heading', { level: 1, name: 'พบ 4 รายการ สำหรับ "excel"' })).toBeInTheDocument();
        const chips = within(screen.getByRole('group', { name: 'ประเภทผลลัพธ์' })).getAllByRole('button');
        expect(chips.map((b) => b.textContent)).toEqual(['ทั้งหมด (4)', 'คอร์ส (2)', 'เส้นทางการเรียน (1)', 'ผู้สอน (1)']);
        expect(chips[0]).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['คอร์ส (2)', 'เส้นทางการเรียน (1)', 'ผู้สอน (1)']);
        expect(screen.getByRole('link', { name: 'ดูคอร์สทั้งหมดที่ตรงกับ "excel"' })).toHaveAttribute('href', '/courses?q=excel');
        expect(screen.getByRole('link', { name: /เส้นทาง Excel/ })).toHaveAttribute('href', '/paths/5');
        expect(screen.getByRole('link', { name: /4 คอร์ส/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ครูเอ/ })).toHaveAttribute('href', '/instructors/9');
    });

    it('type chips replace the URL; a new query is pushed on submit only', () => {
        render(<SearchView query={{ q: 'excel', type: 'all' }} result={results()} />);
        fireEvent.click(screen.getByRole('button', { name: 'ผู้สอน (1)' }));
        expect(router.replace).toHaveBeenCalledWith('/search?q=excel&type=instructors', { scroll: false });
        const box = screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' });
        fireEvent.change(box, { target: { value: 'PDPA' } });
        expect(router.push).not.toHaveBeenCalled();
        fireEvent.submit(box.closest('form'));
        expect(router.push).toHaveBeenCalledWith('/search?q=PDPA', { scroll: false });
    });

    it('a selected type with no hits offers "all results"', () => {
        render(<SearchView query={{ q: 'excel', type: 'paths' }} result={results({ type: 'paths', counts: { courses: 2, paths: 0, instructors: 0 }, total: 2, paths: [], instructors: [] })} />);
        expect(screen.getByText('ไม่พบผลลัพธ์ในหมวดนี้')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ดูผลลัพธ์ทั้งหมด' }));
        expect(router.replace).toHaveBeenCalledWith('/search?q=excel', { scroll: false });
    });
});

describe('states', () => {
    it('no results (B10.2): the query words and categories as suggestions, plus the AI link', () => {
        const empty = results({
            q: 'excl รายงานยอดขาย',
            counts: { courses: 0, paths: 0, instructors: 0 },
            total: 0,
            courses: [],
            paths: [],
            instructors: [],
            suggestions: [{ id: '3', name: 'ทักษะสำนักงาน' }],
        });
        render(<SearchView query={{ q: 'excl รายงานยอดขาย', type: 'courses' }} result={empty} />);
        expect(screen.getByRole('heading', { level: 1, name: 'ไม่พบคอร์สที่ตรงกับ "excl รายงานยอดขาย"' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'excl' })).toHaveAttribute('href', '/search?q=excl');
        expect(screen.getByRole('link', { name: 'รายงานยอดขาย' })).toHaveAttribute('href', `/search?q=${encodeURIComponent('รายงานยอดขาย')}`);
        expect(screen.getByRole('link', { name: 'ทักษะสำนักงาน' })).toHaveAttribute('href', '/courses?category=3');
        expect(screen.getByRole('link', { name: 'ล้างตัวกรองทั้งหมด' })).toHaveAttribute('href', `/search?${new URLSearchParams({ q: 'excl รายงานยอดขาย' })}`);
        expect(screen.getAllByRole('link', { name: 'ลองถาม AI แทน' }).length).toBeGreaterThan(0);
    });

    it('prompt, too short, instructors list and error', () => {
        const { rerender } = render(<SearchView query={{ q: '', type: 'all' }} result={{ kind: 'prompt' }} />);
        expect(screen.getByText('ค้นหาคอร์ส เส้นทางการเรียน และผู้สอน')).toBeInTheDocument();
        rerender(<SearchView query={{ q: 'a', type: 'all' }} result={{ kind: 'short' }} />);
        expect(screen.getByText('พิมพ์อย่างน้อย 2 ตัวอักษร')).toBeInTheDocument();
        rerender(<SearchView query={{ q: '', type: 'instructors' }} result={{ kind: 'instructors', items: [{ id: 9, name: 'ครูเอ', headline: null, avatarUrl: null }] }} />);
        expect(screen.getByRole('heading', { level: 1, name: 'ผู้สอนทั้งหมด' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ครูเอ/ })).toBeInTheDocument();
        rerender(<SearchView query={{ q: 'excel', type: 'all' }} result={{ kind: 'error', error: { code: 'RATE_LIMITED', message: 'ค้นหาบ่อยเกินไป รอสักครู่แล้วลองใหม่' } }} />);
        expect(screen.getByRole('alert')).toHaveTextContent('ค้นหาไม่สำเร็จ');
        expect(screen.getByRole('alert')).toHaveTextContent('ค้นหาบ่อยเกินไป');
        fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(router.refresh).toHaveBeenCalled();
    });

    it('loading skeleton', () => {
        render(<SearchPageSkeleton />);
        expect(screen.getByRole('status', { name: 'กำลังค้นหา' })).toHaveAttribute('aria-busy', 'true');
    });

    it('keeps titles, names and the query as text', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        render(
            <SearchView
                query={{ q: evil, type: 'all' }}
                result={results({ q: evil, courses: [course(1, evil)], paths: [{ id: 5, title: evil, summary: evil, level: 'beginner', courseCount: 1 }], instructors: [{ id: 9, name: evil, headline: evil, avatarUrl: 'javascript:alert(1)' }] })}
            />,
        );
        expect(document.querySelector('img[onerror]')).toBeNull();
        expect(screen.getAllByText(evil).length).toBeGreaterThan(2);
        expect(window.__pwned).toBeUndefined();
    });
});
