/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import AdminDashboard from './AdminDashboard';
import InstructorDashboard from './InstructorDashboard';
import { activityLine, agoText, parseRange, tickLabel, topCourseRows, trendPoints } from './model';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
// recharts needs a real layout; the chart's numbers are covered by the text summary.
jest.mock('./TrendChart', () => ({ __esModule: true, default: ({ points }) => <div data-testid="trend-chart">{points.length} points</div> }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'teacher', fullName: 'ครู สอนดี', role: 'instructor' };
const ok = (data) => Promise.resolve({ ok: true, status: 200, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

const DASH = (range) => ({
    range,
    kpis: { activeLearners: 39, enrolments: 59, completions: 13, certificates: 11, averageScore: 32.88, learningMinutes: 75 },
    trend: [
        { date: '2026-11-13', enrolments: 4, completions: 1, learningMinutes: 3 },
        { date: '2026-11-14', enrolments: 2, completions: 0, learningMinutes: 0 },
    ],
    topCourses: [
        { courseId: 46, title: 'Google Sheets เริ่มต้นใช้งาน', enrolments: 26, completions: 5, averageScore: 0 },
        { courseId: 54, title: 'การนำเสนออย่างมั่นใจ', enrolments: 13, completions: 3, averageScore: 0 },
    ],
});

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        if (key === 'GET /api/admin/dashboard') return ok(DASH(new URL(path, 'http://x').searchParams.get('range')));
        if (key === 'GET /api/admin/stats') return ok({ totals: { publicCourses: 10, pendingEnrollmentApprovals: 36 } });
        if (key === 'GET /api/admin/audit') return ok({ items: [{ id: 1, action: 'UPDATE', entity: 'USER', actorUsername: 'demo-admin', details: { email: 'secret@example.test' }, createdAt: new Date().toISOString() }] });
        if (key === 'GET /api/admin/media/transcripts') return ok([{ id: 3, mediaItemId: 7, status: 'FAILED', lastError: 'ไม่พบเสียงในไฟล์' }]);
        if (key === 'GET /api/admin/media/items') return ok({ items: [{ id: 7, title: 'วิดีโอล้างมือ' }] });
        if (key === 'GET /api/admin/courses') return ok({ courses: [{ id: 46, title: 'Google Sheets เริ่มต้นใช้งาน', authoringStatus: 'active' }, { id: 99, title: 'คอร์สใหม่', authoringStatus: 'draft' }] });
        return fail(404, 'NOT_FOUND');
    });
}

const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard');
});

describe('model', () => {
    test('parseRange only knows 7d / 30d / 90d', () => {
        expect(parseRange('7d')).toBe('7d');
        expect(parseRange(['90d'])).toBe('90d');
        expect(parseRange('365d')).toBe('30d');
        expect(parseRange(undefined)).toBe('30d');
    });
    test('trend / ticks / top courses / activity / ago', () => {
        expect(trendPoints([{ date: '2026-11-01', enrolments: '3' }, { date: 'bad' }])).toEqual([{ date: '2026-11-01', enrolments: 3, completions: 0 }]);
        expect(tickLabel('2026-11-01', 3)).toBe('1 พ.ย.');
        expect(tickLabel('2026-11-15', 3)).toBe('15');
        expect(tickLabel('2026-11-15', 0)).toBe('15 พ.ย.');
        expect(topCourseRows([{ courseId: 1, title: 'ก', enrolments: 10 }, { courseId: 2, title: 'ข', enrolments: 5 }]).map((r) => r.share)).toEqual([100, 50]);
        expect(activityLine({ action: 'DELETE', entity: 'QUESTIONNAIRE', actorUsername: 'admin' })).toBe('admin ลบแบบสอบถาม');
        expect(activityLine({ action: 'WEIRD', entity: 'THING' })).toBe('ผู้ดูแล ทำรายการในระบบ');
        const now = new Date('2026-11-14T10:00:00Z');
        expect(agoText('2026-11-14T09:55:00Z', now)).toBe('5 นาที');
        expect(agoText('2026-11-14T07:00:00Z', now)).toBe('3 ชม.');
        expect(agoText('2026-11-11T10:00:00Z', now)).toBe('3 วัน');
    });
});

describe('admin dashboard', () => {
    test('loading: KPI skeletons and the card titles stay', async () => {
        let release;
        apiFetch.mockImplementation(() => new Promise((r) => { release = r; }));
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        expect(screen.getByText('ผู้เรียนที่ใช้งานอยู่')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'การลงทะเบียนและเรียนจบ' })).toBeInTheDocument();
        expect(screen.queryByText('39')).not.toBeInTheDocument();
        await act(async () => release?.({ ok: true, status: 200, data: {} }));
    });

    test('ready: real numbers, no deltas, top courses, activity without details, failed transcripts with titles', async () => {
        routeApi();
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        expect(await screen.findByText('39')).toBeInTheDocument();
        expect(screen.getByText('10')).toBeInTheDocument();
        expect(screen.getByText('36')).toBeInTheDocument();
        expect(screen.getByText('ต้องดำเนินการ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ตรวจและอนุมัติ/ })).toHaveAttribute('href', '/admin-dashboard/learn/enrollment');
        expect(screen.getByText('ลงทะเบียน 6 ครั้ง เรียนจบ 1 ครั้ง ในช่วงนี้')).toBeInTheDocument();
        expect(screen.getByText('1 ชม. 15 นาที')).toBeInTheDocument();
        expect(screen.getByRole('listitem', { name: 'Google Sheets เริ่มต้นใช้งาน ลงทะเบียน 26 คน' })).toBeInTheDocument();
        expect(await screen.findByText('demo-admin แก้ไขผู้ใช้')).toBeInTheDocument();
        expect(screen.queryByText(/secret@example\.test/)).not.toBeInTheDocument();
        expect(await screen.findByText('วิดีโอล้างมือ')).toBeInTheDocument();
        expect(screen.getByText('ไม่พบเสียงในไฟล์')).toBeInTheDocument();
        expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
    });

    test('range switch refetches with ?range= and writes it to the URL', async () => {
        routeApi();
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        await screen.findByText('39');
        await userEvent.click(screen.getByRole('combobox', { name: 'ช่วงเวลา' }));
        await userEvent.click(await screen.findByRole('option', { name: '7 วันล่าสุด' }));
        await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/admin/dashboard?range=7d', expect.anything()));
        expect(window.location.search).toBe('?range=7d');
    });

    test('a failing card shows its own red box and retries without touching the others', async () => {
        let calls = 0;
        routeApi({ 'GET /api/admin/dashboard': () => { calls += 1; return calls === 1 ? fail(500, 'DASHBOARD_FAILED', 'ไม่สามารถสร้างแดชบอร์ดได้') : ok(DASH('30d')); } });
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        const chart = (await screen.findByRole('heading', { name: 'การลงทะเบียนและเรียนจบ' })).closest('section');
        expect(await within(chart).findByText('ไม่สามารถสร้างแดชบอร์ดได้')).toBeInTheDocument();
        expect(await screen.findByText('10')).toBeInTheDocument(); // stats still fine
        await userEvent.click(within(chart).getByRole('button', { name: 'ลองใหม่' }));
        expect(await within(chart).findByTestId('trend-chart')).toBeInTheDocument();
    });

    test('empty lists read as empty, not as zeros invented', async () => {
        routeApi({
            'GET /api/admin/dashboard': () => ok({ ...DASH('30d'), topCourses: [] }),
            'GET /api/admin/audit': () => ok({ items: [] }),
            'GET /api/admin/media/transcripts': () => ok([]),
        });
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        expect(await screen.findByText('ยังไม่มีการลงทะเบียน')).toBeInTheDocument();
        expect(await screen.findByText('ยังไม่มีกิจกรรม')).toBeInTheDocument();
        expect(await screen.findByText('ไม่มีงานที่ล้มเหลว')).toBeInTheDocument();
    });

    test('401 opens the session dialog', async () => {
        routeApi({ 'GET /api/admin/stats': () => fail(401, 'UNAUTHORIZED') });
        wrap(<AdminDashboard user={ADMIN} initialRange="30d" />);
        expect(await screen.findByRole('dialog', { name: 'เซสชันหมดอายุ เข้าสู่ระบบอีกครั้ง' })).toBeInTheDocument();
    });
});

describe('instructor dashboard', () => {
    test('own courses with counts from the scoped dashboard; no admin-only calls', async () => {
        routeApi();
        wrap(<InstructorDashboard user={INSTRUCTOR} initialRange="30d" />);
        expect(await screen.findByRole('heading', { name: 'แดชบอร์ดผู้สอน' })).toBeInTheDocument();
        const list = await screen.findByRole('list', { name: 'คอร์สของฉัน' });
        expect(within(list).getByText('คอร์สใหม่')).toBeInTheDocument();
        expect(await within(list).findByText('19%')).toBeInTheDocument(); // 5 of 26
        expect(within(list).getByRole('link', { name: 'ผู้เรียนของ Google Sheets เริ่มต้นใช้งาน' })).toHaveAttribute('href', '/admin-dashboard/learn/learner-status?courseId=46');
        const called = apiFetch.mock.calls.map(([path]) => path.split('?')[0]);
        expect(called).not.toContain('/api/admin/stats');
        expect(called).not.toContain('/api/admin/audit');
    });

    test('no courses yet', async () => {
        routeApi({ 'GET /api/admin/courses': () => ok({ courses: [] }) });
        wrap(<InstructorDashboard user={INSTRUCTOR} initialRange="30d" />);
        expect(await screen.findByText('ยังไม่มีคอร์สที่คุณสอน')).toBeInTheDocument();
    });
});
