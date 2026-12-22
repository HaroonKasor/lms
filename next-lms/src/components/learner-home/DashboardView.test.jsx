/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import DashboardView from './DashboardView';
import DashboardSkeleton from './DashboardSkeleton';
import { WeeklyCard } from './sections';

const mockRouter = { refresh: jest.fn(), replace: jest.fn(), push: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/dashboard',
}));

const viewer = { id: 9, username: 'demo-learner', fullName: 'มานี เรียนรู้', firstName: 'มานี', role: 'learner', avatar: null };
const NOW = '2026-11-13T05:00:00.000Z';

const course = (id, over = {}) => ({ id, title: `คอร์ส ${id}`, category: { id: 3, name: 'ทักษะสำนักงาน' }, level: 'beginner', free: true, coverUrl: null, estimatedMinutes: 45, enrollmentCount: 12, ...over });

function activeData(over = {}) {
    return {
        status: 'ok',
        kind: 'active',
        now: NOW,
        hero: {
            course: { id: 50, title: 'Excel เพื่อการทำงาน', coverUrl: null },
            progress: 42,
            clip: { position: 4, total: 9, title: 'วิธีใช้ IF ซ้อนกัน' },
            remaining: { lessons: 5, minutes: 48 },
            continueHref: '/courses/50/learn',
            courseHref: '/courses/50',
        },
        weekly: null,
        path: {
            id: 1,
            title: 'แผนงานออฟฟิศยุคดิจิทัล',
            hasCertificate: true,
            certificateIssued: false,
            steps: [
                { id: 46, title: 'Excel พื้นฐาน', minutes: 108, status: 'done', progress: 0, enrolled: true, href: '/courses/46' },
                { id: 50, title: 'Google Sheets', minutes: 80, status: 'current', progress: 42, enrolled: true, href: '/courses/50/learn' },
                { id: 53, title: 'PDPA', minutes: 80, status: 'next', progress: 0, enrolled: false, href: '/courses/53' },
            ],
            done: 1,
            total: 3,
            next: { href: '/courses/50/learn' },
            href: '/paths/1',
        },
        learning: [
            { ...course(50, { title: 'Google Sheets สำหรับงานทีม' }), lessonCount: 9, href: '/courses/50/learn', progress: { percent: 42, done: 4, total: 9 } },
            { ...course(51, { title: 'คอร์สสื่อ' }), lessonCount: null, href: '/courses/51/play', progress: { percent: 10 } },
        ],
        tasks: {
            total: 2,
            items: [
                { key: 'round-1', kind: 'roundEnds', date: '2026-11-19T00:00:00.000Z', course: 'ความปลอดภัย', round: 'รอบที่ 1', daysLeft: 6, href: '/courses/52/learn' },
                { key: 'questionnaire-53', kind: 'questionnaire', course: 'PDPA', round: '', daysLeft: null, href: '/courses/53' },
            ],
        },
        certificates: [{ code: 'cert_abc', title: 'Excel พื้นฐาน', isPath: false, issuedAt: '2026-10-14T00:00:00.000Z' }],
        recommendations: [
            { course: course(60, { title: 'Excel ขั้นกลาง' }), reason: { kind: 'completed', title: 'Excel พื้นฐาน' } },
            { course: course(61, { title: 'นำเสนองาน' }), reason: { kind: 'popular' } },
        ],
        ...over,
    };
}

function renderView(data) {
    return render(
        <ToastProvider>
            <DashboardView viewer={viewer} data={data} />
        </ToastProvider>,
    );
}

beforeEach(() => jest.clearAllMocks());

describe('B2.1 with data', () => {
    test('greeting, hero, path, learning cards, tasks, certificates, recommendations', () => {
        renderView(activeData());
        expect(screen.getByRole('heading', { level: 1, name: 'สวัสดี มานี' })).toBeInTheDocument();

        // Hero: next clip + continue link to the section player
        expect(screen.getByText('คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เรียนต่อ' })).toHaveAttribute('href', '/courses/50/learn');

        // Weekly: no API yet → its own empty state, never invented numbers
        expect(screen.getByText('ยังไม่มีข้อมูลเวลาเรียน')).toBeInTheDocument();

        // Path
        const path = screen.getByRole('region', { name: 'เส้นทางของฉัน' });
        expect(within(path).getByText('เรียนจบ 1 จาก 3 คอร์ส')).toBeInTheDocument();
        expect(within(path).getByText('กำลังเรียน 42%')).toBeInTheDocument();
        expect(within(path).getByText('รับเมื่อจบครบ')).toBeInTheDocument();
        expect(within(path).getByRole('link', { name: 'ไปต่อ' })).toHaveAttribute('href', '/courses/50/learn');

        // Learning cards: /learn for section courses, /play for media courses
        const learning = screen.getByRole('region', { name: 'กำลังเรียน' });
        const links = within(learning).getAllByRole('link');
        expect(links.map((a) => a.getAttribute('href'))).toEqual(['/my-courses', '/courses/50/learn', '/courses/51/play']);

        // Tasks with days-left pill
        const tasks = screen.getByRole('region', { name: /ต้องทำให้เสร็จ/ });
        expect(within(tasks).getByText('รอบเรียนจะสิ้นสุดวันที่ 19 พ.ย. 2569')).toBeInTheDocument();
        expect(within(tasks).getByText('เหลือ 6 วัน')).toBeInTheDocument();
        expect(within(tasks).getByText('ทำแบบสอบถามหลังเรียน')).toBeInTheDocument();

        // Certificates open the verify page
        expect(screen.getByRole('link', { name: 'ดูใบประกาศ Excel พื้นฐาน' })).toHaveAttribute('href', '/certificates/cert_abc');

        // Recommendations carry their reason
        expect(screen.getByText('เพราะคุณเรียน Excel พื้นฐาน จบแล้ว')).toBeInTheDocument();
        expect(screen.getByText('คอร์สยอดนิยม')).toBeInTheDocument();
    });

    test('media hero continues in /play', () => {
        renderView(activeData({ hero: { ...activeData().hero, continueHref: '/courses/51/play', clip: { position: 2, total: 5, title: 'คลิปสอง' } } }));
        expect(screen.getByRole('link', { name: 'เรียนต่อ' })).toHaveAttribute('href', '/courses/51/play');
        expect(screen.getByText('คลิป 2 จาก 5 · คลิปสอง')).toBeInTheDocument();
    });
});

describe('B2.1 empty sections', () => {
    test('each section shows its own empty state', () => {
        renderView(activeData({ hero: null, path: null, learning: [], tasks: { items: [], total: 0 }, certificates: [], recommendations: [] }));
        expect(screen.getByText('ไม่มีคอร์สที่เรียนค้างไว้')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่ได้เริ่มเส้นทางการเรียน')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เลือกเส้นทาง' })).toHaveAttribute('href', '/paths');
        expect(screen.getByText('ยังไม่มีคอร์สที่กำลังเรียน')).toBeInTheDocument();
        expect(screen.getByText('ไม่มีงานค้าง')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่มีใบประกาศ')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่มีคอร์สแนะนำ')).toBeInTheDocument();
    });
});

describe('errors and loading', () => {
    test('page error: red box with retry', async () => {
        const user = userEvent.setup();
        renderView({ status: 'error' });
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดหน้าหลักไม่สำเร็จ');
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
    });

    test('certificates error stays inside its panel', async () => {
        const user = userEvent.setup();
        renderView(activeData({ certificates: { ok: false } }));
        const panel = screen.getByRole('region', { name: 'ใบประกาศล่าสุด' });
        expect(within(panel).getByRole('alert')).toHaveTextContent('โหลดส่วนนี้ไม่สำเร็จ');
        expect(screen.getByText('คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(mockRouter.refresh).toHaveBeenCalled();
    });

    test('a streamed section fails on its own; the others still render', async () => {
        renderView(activeData({ weekly: Promise.resolve({ ok: false }), path: Promise.resolve({ ok: true, value: null }) }));
        const weekly = await screen.findByRole('region', { name: 'เวลาเรียนสัปดาห์นี้' });
        expect(within(weekly).getByRole('alert')).toHaveTextContent('โหลดส่วนนี้ไม่สำเร็จ');
        expect(within(weekly).getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
        expect(await screen.findByText('ยังไม่ได้เริ่มเส้นทางการเรียน')).toBeInTheDocument();
        expect(screen.getByText('คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน')).toBeInTheDocument();
    });

    test('B2.1c skeleton is busy and labelled', () => {
        const { container } = render(<DashboardSkeleton />);
        expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
        expect(screen.getByText('กำลังโหลดหน้าหลัก')).toBeInTheDocument();
    });

    test('weekly card draws real minutes when an API provides them', () => {
        const days = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map((label, i) => ({ key: label, label, minutes: [25, 40, 0, 35, 0, 0, 0][i], today: i === 3 }));
        render(<WeeklyCard weekly={{ totalMinutes: 100, averageMinutes: 25, todayMinutes: 35, days }} />);
        expect(screen.getByText('1 ชม. 40 น.')).toBeInTheDocument();
        expect(screen.getByText('พฤ 35 นาที')).toBeInTheDocument();
    });
});

describe('B2.1b new learner', () => {
    test('three ways to start with real counts, then popular beginner courses', () => {
        renderView({
            status: 'ok',
            kind: 'new',
            now: NOW,
            start: { assessment: { questions: 10, minutes: 8 }, pathCount: 5, courseCount: 24, allFree: true },
            popular: [course(1, { title: 'Excel พื้นฐาน' }), course(2, { title: 'PDPA' })],
        });
        expect(screen.getByRole('heading', { level: 1, name: 'ยินดีต้อนรับ มานี' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ทำแบบทดสอบวัดระดับ/ })).toHaveAttribute('href', '/assessment');
        expect(screen.getByText('10 ข้อ · ประมาณ 8 นาที')).toBeInTheDocument();
        expect(screen.getByText('มี 5 เส้นทาง')).toBeInTheDocument();
        expect(screen.getByText('24 คอร์ส · เรียนฟรี')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'คอร์สยอดนิยมสำหรับผู้เริ่มต้น' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Excel พื้นฐาน/ })).toHaveAttribute('href', '/courses/1');
    });

    test('no public courses: empty state', () => {
        renderView({ status: 'ok', kind: 'new', now: NOW, start: { assessment: null, pathCount: 0, courseCount: 0, allFree: false }, popular: [] });
        expect(screen.getByText('ยังไม่มีคอร์สที่เปิดสอน')).toBeInTheDocument();
    });
});
