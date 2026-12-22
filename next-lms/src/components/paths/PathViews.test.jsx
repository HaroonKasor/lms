/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

const router = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/paths' }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

import { apiFetch } from '@/lib/client/apiFetch';
import { ToastProvider } from '@/components/ui/Toast';
import PathCard from '@/components/ui/PathCard';
import PathsList from './PathsList';
import PathDetail from './PathDetail';
import { enrolView, loginHref } from './PathEnroll';

const office = { id: 3, name: 'ทักษะสำนักงาน' };
const course = (id, title) => ({ id, title, level: 'beginner', category: office, coverUrl: null, estimatedMinutes: 60, enrollmentCount: 2, isRequired: true });
const PATH = {
    id: 7,
    title: 'เส้นทางทักษะสำนักงาน',
    description: '',
    outcomeLine: 'ทำงานเอกสารได้มั่นใจขึ้น',
    summary: 'สำหรับพนักงานใหม่',
    level: 'beginner',
    hasCertificate: true,
    courseCount: 2,
    estimatedMinutes: 120,
    category: office,
    courses: [course(1, 'Excel'), course(2, 'Sheets')],
};

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
});

describe('PathsList states (B3.1 / B3.2)', () => {
    const data = { total: 1, paths: [PATH], categories: [{ id: '3', name: 'ทักษะสำนักงาน', count: 1 }], selected: '' };

    it('data: count, category links and cards', () => {
        render(<PathsList data={data} />);
        expect(screen.getByRole('heading', { level: 1, name: 'เส้นทางการเรียนรู้' })).toBeInTheDocument();
        expect(screen.getByText('1 เส้นทาง')).toBeInTheDocument();
        const nav = screen.getByRole('navigation', { name: 'หมวดหมู่' });
        expect(within(nav).getByRole('link', { name: 'ทั้งหมด' })).toHaveAttribute('aria-current', 'page');
        expect(within(nav).getByRole('link', { name: 'ทักษะสำนักงาน' })).toHaveAttribute('href', '/paths?category=3');
        expect(screen.getByRole('link', { name: /เส้นทางทักษะสำนักงาน/ })).toHaveAttribute('href', '/paths/7');
        expect(screen.getByText(/2 คอร์ส · 2 ชม\. · เริ่มต้น/)).toBeInTheDocument();
    });

    it('empty in a category (B3.2), empty overall, error', () => {
        const { rerender } = render(<PathsList data={{ ...data, paths: [], selected: '3' }} />);
        expect(screen.getByText('ยังไม่มีเส้นทางในหมวดนี้')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูเส้นทางทั้งหมด' })).toHaveAttribute('href', '/paths');
        rerender(<PathsList data={{ total: 0, paths: [], categories: [], selected: '' }} />);
        expect(screen.getByText('ยังไม่มีเส้นทางการเรียนรู้')).toBeInTheDocument();
        rerender(<PathsList data={null} error={{ code: 'INTERNAL_ERROR' }} />);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดเส้นทางการเรียนรู้ไม่สำเร็จ');
        fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(router.refresh).toHaveBeenCalled();
    });
});

describe('enrol states (B3.3 / B3.3b / B3.3c)', () => {
    it('enrolView picks the right call to action', () => {
        expect(enrolView({ signedIn: false, progress: null, courseCount: 2 })).toEqual({ kind: 'login' });
        expect(enrolView({ signedIn: true, progress: { enrolled: false }, courseCount: 2 })).toEqual({ kind: 'start' });
        expect(enrolView({ signedIn: true, progress: { enrolled: true, done: 0, total: 2, nextCourseId: 1, startedAny: false }, courseCount: 2 })).toEqual({ kind: 'first', courseId: 1 });
        expect(enrolView({ signedIn: true, progress: { enrolled: true, done: 1, total: 2, nextCourseId: 2, startedAny: true }, courseCount: 2 })).toEqual({ kind: 'continue', courseId: 2 });
        expect(enrolView({ signedIn: true, progress: { enrolled: true, done: 2, total: 2 }, courseCount: 2 })).toEqual({ kind: 'done' });
        expect(enrolView({ signedIn: true, progress: null, courseCount: 0 })).toEqual({ kind: 'none' });
    });

    it('login link only ever points back to /paths/<digits>', () => {
        expect(loginHref(7)).toBe('/login?next=%2Fpaths%2F7');
        expect(loginHref('https://evil.example')).toBe('/login');
        expect(loginHref('7/../../x')).toBe('/login');
    });

    it('anonymous: the button goes to login', () => {
        wrap(<PathDetail path={PATH} progress={null} signedIn={false} />);
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มเส้นทางนี้' }));
        expect(router.push).toHaveBeenCalledWith('/login?next=%2Fpaths%2F7');
        expect(apiFetch).not.toHaveBeenCalled();
    });

    it('signed in: confirm lists the courses, then POST start { allCourses: true } and refresh', async () => {
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { success: true } });
        wrap(<PathDetail path={PATH} progress={{ enrolled: false, done: 0, total: 2, nextCourseId: 1, startedAny: false, completedIds: [] }} signedIn />);
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มเส้นทางนี้' }));
        const dialog = screen.getByRole('dialog', { name: 'ลงทะเบียนทั้ง 2 คอร์ส' });
        expect(within(dialog).getByText('Excel')).toBeInTheDocument();
        expect(within(dialog).getByText('บางคอร์สอาจต้องรออนุมัติ ระบบจะแจ้งสถานะแต่ละคอร์ส')).toBeInTheDocument();
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'ลงทะเบียน 2 คอร์ส' }));
        });
        expect(apiFetch).toHaveBeenCalledWith('/api/paths/7/start', { method: 'POST', body: { allCourses: true } });
        expect(router.refresh).toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('signed in: an expired session sends the learner to login', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 401, error: { code: 'UNAUTHORIZED', message: 'x' } });
        wrap(<PathDetail path={PATH} progress={{ enrolled: false, done: 0, total: 2 }} signedIn />);
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มเส้นทางนี้' }));
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'ลงทะเบียน 2 คอร์ส' }));
        });
        expect(router.push).toHaveBeenCalledWith('/login?next=%2Fpaths%2F7');
    });

    it('signed in: a server error keeps the dialog and shows a toast', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 500, error: { code: 'INTERNAL_ERROR', message: 'x' } });
        wrap(<PathDetail path={PATH} progress={{ enrolled: false, done: 0, total: 2 }} signedIn />);
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มเส้นทางนี้' }));
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'ลงทะเบียน 2 คอร์ส' }));
        });
        expect(await screen.findByText('ลงทะเบียนเส้นทางไม่สำเร็จ ลองใหม่อีกครั้ง')).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('enrolled (B3.3c): progress and "ไปคอร์สแรก"; completed courses are marked', () => {
        wrap(<PathDetail path={PATH} progress={{ enrolled: true, done: 1, total: 2, nextCourseId: 2, startedAny: true, completedIds: [1] }} signedIn />);
        expect(screen.getByText('เรียนแล้ว 1 จาก 2 คอร์ส')).toBeInTheDocument();
        expect(screen.getByText('50%')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เรียนต่อ' })).toHaveAttribute('href', '/courses/2');
        expect(screen.getByText('เรียนจบแล้ว')).toBeInTheDocument();
    });
});

describe('detail content and safety', () => {
    it('facts, timeline, certificate and FAQ follow the data', () => {
        wrap(<PathDetail path={PATH} progress={null} signedIn={false} />);
        expect(screen.getByRole('heading', { level: 1, name: PATH.title })).toBeInTheDocument();
        const facts = screen.getByRole('list', { name: 'ข้อมูลเส้นทาง' });
        expect(facts).toHaveTextContent('2 คอร์ส');
        expect(facts).toHaveTextContent('ระดับเริ่มต้น');
        expect(screen.getByText('ได้เมื่อเรียนจบทั้ง 2 คอร์ส · ตรวจสอบได้ด้วย QR')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูคอร์ส Excel' })).toHaveAttribute('href', '/courses/1');
        expect(screen.getByRole('button', { name: 'ต้องเรียนตามลำดับหรือไม่' })).toHaveAttribute('aria-expanded', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'ต้องเรียนครบทุกคอร์สไหม' }));
        expect(screen.getByText('เรียนบางคอร์สได้ แต่ใบประกาศเส้นทางจะออกเมื่อเรียนจบครบทั้ง 2 คอร์ส')).toBeVisible();
    });

    it('no certificate section or certificate FAQ when the path has none', () => {
        wrap(<PathDetail path={{ ...PATH, hasCertificate: false }} progress={null} signedIn={false} />);
        expect(screen.queryByText('ใบประกาศเมื่อจบทั้งเส้นทาง')).not.toBeInTheDocument();
        expect(screen.queryByText('ต้องเรียนครบทุกคอร์สไหม')).not.toBeInTheDocument();
    });

    it('titles render as text, never HTML', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        wrap(<PathDetail path={{ ...PATH, title: evil, outcomeLine: evil, courses: [course(1, evil)] }} progress={null} signedIn={false} />);
        expect(document.querySelector('img[onerror]')).toBeNull();
        expect(screen.getAllByText(evil).length).toBeGreaterThan(1);
        expect(window.__pwned).toBeUndefined();
    });

    it('PathCard leaves the count out instead of printing "undefined คอร์ส"', () => {
        render(<PathCard path={{ id: 1, title: 'x', level: 'beginner' }} />);
        expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
        expect(screen.getByText('เริ่มต้น')).toBeInTheDocument();
    });
});
