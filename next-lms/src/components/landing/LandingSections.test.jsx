/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';

// Server-only modules behind landingData are replaced: these tests render the
// sections from mocked data, the pure helpers are tested further down.
jest.mock('next/server', () => ({ connection: jest.fn(async () => {}) }));
const refresh = jest.fn();
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push, replace: jest.fn(), prefetch: jest.fn() }), usePathname: () => '/' }));
jest.mock('@/lib/server/public-catalogue', () => ({ listPublicCourses: jest.fn(), toCourseCard: (x) => x }));
jest.mock('@/app/api/paths/route', () => ({ GET: jest.fn() }));
jest.mock('@/app/api/instructors/[id]/route', () => ({ GET: jest.fn() }));
jest.mock('@/app/api/course-reviews/route', () => ({ GET: jest.fn() }));

const catalogue = jest.requireMock('@/lib/server/public-catalogue');
const pathsRoute = jest.requireMock('@/app/api/paths/route');
const instructorRoute = jest.requireMock('@/app/api/instructors/[id]/route');
const reviewsRoute = jest.requireMock('@/app/api/course-reviews/route');

// jsdom has no fetch Request; the route handlers only read request.url here.
if (typeof globalThis.Request === 'undefined') {
    globalThis.Request = class {
        constructor(url) {
            this.url = String(url);
        }
    };
}

import { CoursesContent } from './CoursesSection';
import { PathsContent } from './PathsSection';
import { InstructorsContent, ReviewsContent } from './PeopleSections';
import VerifySection from './VerifySection';
import { FaqSection } from './StaticSections';
import { aggregateInstructors, buildCourseTabs, buildPathViews, pickQuotes } from './landingData';

const json = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => body });

const card = (id, extra = {}) => ({
    id,
    title: `คอร์ส ${id}`,
    description: '',
    category: { id: 22, name: 'ทักษะสำนักงาน', slug: 'office' },
    level: 'beginner',
    format: 'video',
    free: true,
    instructors: [{ id: 37, name: 'อาจารย์ สาธิต' }],
    coverUrl: null,
    estimatedMinutes: 60,
    enrollmentCount: 0,
    ...extra,
});

async function renderServer(Component) {
    const ui = await Component();
    return render(<ToastProvider>{ui}</ToastProvider>);
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

describe('courses section', () => {
    it('shows category tabs and the most popular courses first', async () => {
        catalogue.listPublicCourses.mockResolvedValue([
            card(1, { enrollmentCount: 2 }),
            card(2, { enrollmentCount: 9, category: { id: 23, name: 'ความปลอดภัย' } }),
            card(3, { enrollmentCount: 5 }),
        ]);
        await renderServer(CoursesContent);
        const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
        expect(tabs).toEqual(['ทั้งหมด', 'ทักษะสำนักงาน', 'ความปลอดภัย']);
        const links = within(screen.getByRole('tabpanel')).getAllByRole('link');
        expect(links.map((a) => a.getAttribute('href'))).toEqual(['/courses/2', '/courses/3', '/courses/1']);

        await userEvent.click(screen.getByRole('tab', { name: 'ความปลอดภัย' }));
        expect(within(screen.getByRole('tabpanel')).getAllByRole('link')).toHaveLength(1);
    });

    it('empty catalogue → empty state', async () => {
        catalogue.listPublicCourses.mockResolvedValue([]);
        await renderServer(CoursesContent);
        expect(screen.getByText('ยังไม่มีคอร์สที่เปิดให้เรียน')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('failure → red box with a retry that refreshes the server data', async () => {
        catalogue.listPublicCourses.mockRejectedValue(new Error('db down'));
        await renderServer(CoursesContent);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดคอร์สไม่สำเร็จ');
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(refresh).toHaveBeenCalled();
    });
});

describe('paths section', () => {
    beforeEach(() => catalogue.listPublicCourses.mockResolvedValue([card(46, { estimatedMinutes: 45 }), card(50, { estimatedMinutes: 90 })]));

    it('renders the path tabs and timeline with real course links', async () => {
        pathsRoute.GET.mockReturnValue(json([{ id: 1, title: 'เส้นทางสำนักงาน', level: 'beginner', hasCertificate: true, courses: [{ id: 46, title: 'A' }, { id: 50, title: 'B' }] }]));
        await renderServer(PathsContent);
        expect(screen.getByRole('tab', { name: 'เส้นทางสำนักงาน' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('2 คอร์ส · รวม 2 ชม. 15 น. · ระดับเริ่มต้น')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เริ่มเส้นทางนี้' })).toHaveAttribute('href', '/paths/1');
        expect(screen.getByRole('link', { name: /คอร์สที่ 1/ })).toHaveAttribute('href', '/courses/46');
        expect(screen.getByText('ใบประกาศเส้นทาง')).toBeInTheDocument();
    });

    it('no published path → empty state', async () => {
        pathsRoute.GET.mockReturnValue(json([]));
        await renderServer(PathsContent);
        expect(screen.getByText('ยังไม่มีเส้นทางการเรียนรู้')).toBeInTheDocument();
    });

    it('route failure → error state with retry', async () => {
        pathsRoute.GET.mockReturnValue(json({ error: 'x' }, 500));
        await renderServer(PathsContent);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดเส้นทางการเรียนรู้ไม่สำเร็จ');
        expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
    });
});

describe('instructors section', () => {
    it('uses the public profile line, and still shows the card when a profile fails', async () => {
        catalogue.listPublicCourses.mockResolvedValue([
            card(1),
            card(2),
            card(3, { instructors: [{ id: 40, name: 'ครูบี ใจดี' }] }),
        ]);
        instructorRoute.GET.mockImplementation((_req, { params }) => params.then(({ id }) => (id === '37'
            ? { ok: true, status: 200, json: async () => ({ id: 37, name: 'อาจารย์ สาธิต', headline: 'วิทยากรทักษะสำนักงาน', expertise: ['Excel'] }) }
            : { ok: false, status: 404, json: async () => ({}) })));
        await renderServer(InstructorsContent);
        const links = screen.getAllByRole('link');
        expect(links.map((a) => a.getAttribute('href'))).toEqual(['/instructors/37', '/instructors/40']);
        expect(within(links[0]).getByText('วิทยากรทักษะสำนักงาน')).toBeInTheDocument();
        expect(within(links[0]).getByText('2 คอร์ส')).toBeInTheDocument();
        expect(within(links[1]).getByText('ทักษะสำนักงาน')).toBeInTheDocument();
    });

    it('no instructors → empty state', async () => {
        catalogue.listPublicCourses.mockResolvedValue([]);
        await renderServer(InstructorsContent);
        expect(screen.getByText('ยังไม่มีผู้สอน')).toBeInTheDocument();
    });
});

describe('reviews section', () => {
    it('shows real comments as plain text and the course numbers', async () => {
        catalogue.listPublicCourses.mockResolvedValue([card(53, { title: 'PDPA ภาคปฏิบัติ', enrollmentCount: 7 }), card(50)]);
        reviewsRoute.GET.mockImplementation((req) => (req.url.includes('courseId=53')
            ? json({ summary: { average: 4, count: 7 }, items: [
                { id: 1, rating: 5, comment: '<img src=x onerror=alert(1)>ดีมาก', reviewer: { name: 'กานดา ทบทวน', avatarUrl: null } },
                { id: 2, rating: 4, comment: '   ', reviewer: { name: 'ไม่มีข้อความ' } },
            ] })
            : json({ summary: { average: 0, count: 0 }, items: [] })));
        await renderServer(ReviewsContent);
        expect(screen.getByText('“<img src=x onerror=alert(1)>ดีมาก”')).toBeInTheDocument();
        expect(document.querySelector('img[src="x"]')).toBeNull();
        expect(screen.queryByText('ไม่มีข้อความ')).not.toBeInTheDocument();
        expect(screen.getByText('รีวิวจากผู้เรียนคอร์ส PDPA ภาคปฏิบัติ')).toBeInTheDocument();
        expect(screen.getByText('4.0 / 5')).toBeInTheDocument();
        expect(screen.getByText('คอร์สที่เปิดให้เรียนตอนนี้').parentElement).toHaveTextContent('2');
    });

    it('nobody reviewed yet → empty state, open-course count stays', async () => {
        catalogue.listPublicCourses.mockResolvedValue([card(1)]);
        reviewsRoute.GET.mockReturnValue(json({ summary: { average: 0, count: 0 }, items: [] }));
        await renderServer(ReviewsContent);
        expect(screen.getByText('ยังไม่มีรีวิวจากผู้เรียน')).toBeInTheDocument();
        expect(screen.queryByText(/รีวิวจากผู้เรียนคอร์ส/)).not.toBeInTheDocument();
        expect(screen.getByText('คอร์สที่เปิดให้เรียนตอนนี้')).toBeInTheDocument();
    });

    it('review route failure → error state', async () => {
        catalogue.listPublicCourses.mockResolvedValue([card(1)]);
        reviewsRoute.GET.mockReturnValue(json({}, 500));
        await renderServer(ReviewsContent);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดรีวิวไม่สำเร็จ');
    });
});

describe('static and form sections', () => {
    it('verify form opens /verify/<code>, an empty box only shows a toast', async () => {
        render(<ToastProvider><VerifySection /></ToastProvider>);
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'ตรวจสอบ' }));
        expect(push).not.toHaveBeenCalled();
        expect(await screen.findByText('กรอกเลขที่ใบประกาศก่อนตรวจสอบ')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox', { name: 'เลขที่ใบประกาศ' }), '  GSU/../2569 ');
        await user.click(screen.getByRole('button', { name: 'ตรวจสอบ' }));
        expect(push).toHaveBeenCalledWith('/verify/GSU%2F..%2F2569');
    });

    it('FAQ: first answer open, the rest collapsed', () => {
        render(<FaqSection />);
        const items = document.querySelectorAll('details');
        expect(items).toHaveLength(5);
        expect(items[0]).toHaveAttribute('open');
        expect(items[1]).not.toHaveAttribute('open');
        expect(screen.getByRole('heading', { level: 2, name: 'คำถามที่พบบ่อย' })).toBeInTheDocument();
    });
});

describe('landing data helpers', () => {
    it('buildCourseTabs caps tabs and courses', () => {
        const cards = Array.from({ length: 12 }, (_, i) => card(i + 1, { enrollmentCount: i, category: { id: i % 7, name: `หมวด ${i % 7}` } }));
        const tabs = buildCourseTabs(cards);
        expect(tabs).toHaveLength(6); // ทั้งหมด + 5 categories
        expect(tabs[0].courses).toHaveLength(8);
        expect(tabs[0].courses[0].id).toBe(12);
    });

    it('buildPathViews drops paths without public courses and sums minutes', () => {
        const views = buildPathViews([{ id: 1, title: 'ว่าง', courses: [] }, { id: 2, title: 'มี', courses: [{ id: 5, title: 'x' }] }], [card(5, { estimatedMinutes: 30 })]);
        expect(views).toEqual([expect.objectContaining({ id: 2, totalMinutes: 30, courses: [expect.objectContaining({ id: 5, estimatedMinutes: 30 })] })]);
        expect(buildPathViews(null, [])).toEqual([]);
    });

    it('aggregateInstructors counts courses and collects categories', () => {
        expect(aggregateInstructors([card(1), card(2, { category: { id: 9, name: 'ใหม่' } })])).toEqual([{ id: 37, name: 'อาจารย์ สาธิต', courseCount: 2, categories: ['ทักษะสำนักงาน', 'ใหม่'] }]);
    });

    it('pickQuotes keeps written comments only', () => {
        expect(pickQuotes([{ id: 1, comment: ' ', reviewer: {} }, { id: 2, comment: ' ดี ', rating: 5, reviewer: { name: 'ก' } }])).toEqual([{ id: 2, rating: 5, comment: 'ดี', name: 'ก', avatarUrl: null }]);
    });
});
