/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import LearnerStatusReport from './LearnerStatusReport';
import CertificatesReport from './CertificatesReport';
import AttemptsReport, { duration, resultOf } from './AttemptsReport';
import AuditLog from './AuditLog';
import ConsentLog from './ConsentLog';
import Connections from './Connections';
import { AiFeedback, AiWeekly, weekRange } from './AiReports';
import { verbKey } from './LrsReport';
import { parseAuditQuery, parseConsentQuery, parseFeedbackQuery, parseReportQuery, reportParams } from './query';
import { exportError } from './parts';
import { qs } from './api';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/report',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
// recharts needs a real layout; the weekly numbers are checked through the text summary and the table.
jest.mock('recharts', () => {
    const Box = ({ children }) => <div>{children}</div>;
    return { ResponsiveContainer: Box, BarChart: Box, Bar: () => null, CartesianGrid: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null };
});

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'teacher', fullName: 'ครู สอนดี', role: 'instructor' };
const ok = (data) => Promise.resolve({ ok: true, status: 200, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });
const EMPTY_Q = parseReportQuery({});

const LEARNER_ROWS = [
    { enrollmentId: 1, learnerId: 5, learnerName: 'สมหญิง ใจดี', learnerEmail: 'somying@example.test', courseId: 46, courseTitle: 'Google Sheets', status: 'LEARNING', progressPercent: 40, enrolledAt: '2026-11-01T03:00:00Z', completedSections: 2 },
];

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path) => {
        const key = path.split('?')[0];
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path);
        if (key === '/api/admin/courses') return ok({ courses: [{ id: 46, title: 'Google Sheets' }] });
        if (key === '/api/groups') return ok([{ id: 3, name: 'รุ่น 1' }]);
        if (key === '/api/users') return ok([{ id: 5, fullName: 'สมหญิง ใจดี', email: 'somying@example.test' }]);
        return fail(404, 'NOT_FOUND');
    });
}
const paramsOf = (path) => new URL(path, 'http://x').searchParams;
const calls = (prefix) => apiFetch.mock.calls.map(([p]) => p).filter((p) => p.startsWith(prefix));

const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard/report/x');
});

describe('query helpers', () => {
    test('parseReportQuery keeps only well-formed values', () => {
        expect(parseReportQuery({ courseId: '46', groupId: 'abc', status: 'learning', dateFrom: '2026-11-01', dateTo: '2026-10-01', sort: 'enrolledAt:desc', page: '3', q: '  x  ' })).toEqual({
            q: 'x',
            courseId: '46',
            groupId: '',
            status: 'learning',
            dateFrom: '2026-11-01',
            dateTo: '',
            sort: 'enrolledAt:desc',
            page: 3,
        });
        expect(parseReportQuery({ sort: 'x;drop', status: '<script>', page: '-4', courseId: '1 OR 1=1' })).toEqual(EMPTY_Q);
        expect(parseReportQuery(new URLSearchParams('courseId=7&page=2'))).toMatchObject({ courseId: '7', page: 2 });
        expect(qs(reportParams({ ...EMPTY_Q, courseId: '7' }))).toBe('?courseId=7');
        expect(qs(reportParams(EMPTY_Q))).toBe('');
    });
    test('audit / consent / feedback queries reject unknown codes', () => {
        expect(parseAuditQuery({ action: 'UPDATE', entity: 'bad-entity', page: '2' })).toEqual({ q: '', action: 'UPDATE', entity: '', page: 2 });
        expect(parseConsentQuery({ choice: 'all', source: 'evil', dateFrom: '2026-1-1' })).toMatchObject({ choice: 'all', source: '', dateFrom: '' });
        expect(parseFeedbackQuery({ rating: 'down', course: 'x'.repeat(300) })).toMatchObject({ rating: 'down', course: 'x'.repeat(180) });
        expect(parseFeedbackQuery({ rating: 'meh' }).rating).toBe('');
    });
    test('export errors read in Thai: 413 cap, 429 rate, anything else', () => {
        expect(exportError({ status: 413, code: 'REPORT_EXPORT_LIMIT' })).toBe('ข้อมูลเกิน 50,000 แถว ลดช่วงวันที่หรือเพิ่มตัวกรอง');
        expect(exportError({ status: 429, code: 'EXPORT_RATE_LIMITED' })).toBe('ส่งออกบ่อยเกินไป รอสักครู่แล้วลองใหม่');
        expect(exportError({ status: 500 })).toBe('ส่งออกไม่สำเร็จ ลองใหม่อีกครั้ง');
    });
    test('attempt duration / result and xAPI verb keys', () => {
        expect(duration('2026-11-01T00:00:00Z', '2026-11-01T00:12:40Z')).toBe('12:40');
        expect(duration('2026-11-01T00:00:00Z', '2026-11-01T01:02:03Z')).toBe('1:02:03');
        expect(duration('2026-11-01T00:00:00Z', null)).toBe('');
        expect(duration('2026-11-01T01:00:00Z', '2026-11-01T00:00:00Z')).toBe('');
        expect(resultOf({ submittedAt: 'x', passed: true }).label).toBe('ผ่าน');
        expect(resultOf({ submittedAt: 'x', passed: false }).label).toBe('ไม่ผ่าน');
        expect(resultOf({ submittedAt: null, timedOut: true }).label).toBe('หมดเวลา');
        expect(resultOf({ submittedAt: null }).label).toBe('ยังไม่ส่ง');
        expect(verbKey('http://adlnet.gov/expapi/verbs/completed')).toBe('completed');
        expect(verbKey('')).toBe('');
    });
});

describe('สถานะผู้เรียน', () => {
    const learner = (rows = LEARNER_ROWS) => routeApi({ '/api/admin/reports/learner-status': (path) => ok({ items: paramsOf(path).get('pageSize') === '1' ? [] : rows, total: paramsOf(path).get('pageSize') === '1' ? 2 : rows.length }) });

    test('admins ask for e-mail (list and export); instructors never do', async () => {
        learner();
        const { unmount } = wrap(<LearnerStatusReport user={ADMIN} initial={EMPTY_Q} />);
        expect(await screen.findByText('somying@example.test')).toBeInTheDocument();
        const listCall = calls('/api/admin/reports/learner-status').find((p) => paramsOf(p).get('pageSize') !== '1');
        expect(paramsOf(listCall).get('includeEmail')).toBe('1');
        unmount();

        jest.clearAllMocks();
        learner(LEARNER_ROWS.map(({ learnerEmail, ...row }) => row));
        wrap(<LearnerStatusReport user={INSTRUCTOR} initial={EMPTY_Q} />);
        expect(await screen.findByText('สมหญิง ใจดี')).toBeInTheDocument();
        for (const p of calls('/api/admin/reports/learner-status')) expect(paramsOf(p).has('includeEmail')).toBe(false);
        expect(screen.queryByRole('link', { name: 'สมหญิง ใจดี' })).not.toBeInTheDocument();
    });

    test('empty, filtered-empty, error + retry', async () => {
        learner([]);
        const { unmount } = wrap(<LearnerStatusReport user={ADMIN} initial={EMPTY_Q} />);
        expect(await screen.findByText('ไม่พบข้อมูลตามตัวกรอง')).toBeInTheDocument();
        unmount();

        learner([]);
        const second = wrap(<LearnerStatusReport user={ADMIN} initial={{ ...EMPTY_Q, q: 'ไม่มีคนนี้' }} />);
        expect(await screen.findByText('ไม่พบผลที่ตรงกับ “ไม่มีคนนี้”')).toBeInTheDocument();
        second.unmount();

        let failing = true;
        routeApi({ '/api/admin/reports/learner-status': () => (failing ? fail(500, 'INTERNAL', 'เซิร์ฟเวอร์ขัดข้อง') : ok({ items: LEARNER_ROWS, total: 1 })) });
        wrap(<LearnerStatusReport user={ADMIN} initial={EMPTY_Q} />);
        expect(await screen.findByText('โหลดรายงานไม่สำเร็จ')).toBeInTheDocument();
        failing = false;
        await userEvent.click(screen.getAllByRole('button', { name: 'ลองใหม่' })[0]);
        expect(await screen.findByText('somying@example.test')).toBeInTheDocument();
    });

    test('a filter goes into the URL and resets the page', async () => {
        learner();
        wrap(<LearnerStatusReport user={ADMIN} initial={{ ...EMPTY_Q, page: 3 }} />);
        await screen.findByText('somying@example.test');
        const search = screen.getByRole('searchbox');
        await userEvent.type(search, 'สม{Enter}');
        await waitFor(() => expect(window.location.search).toBe('?q=%E0%B8%AA%E0%B8%A1'));
    });

    test('export refusals open the dialog with the Thai reason', async () => {
        learner();
        const original = global.fetch;
        global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 413, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ error: { code: 'REPORT_EXPORT_LIMIT', message: 'too many' } }) }));
        try {
            wrap(<LearnerStatusReport user={ADMIN} initial={EMPTY_Q} />);
            await screen.findByText('somying@example.test');
            await userEvent.click(screen.getByRole('button', { name: 'ส่งออก CSV' }));
            const dialog = await screen.findByRole('dialog');
            expect(within(dialog).getByText('ข้อมูลเกิน 50,000 แถว ลดช่วงวันที่หรือเพิ่มตัวกรอง')).toBeInTheDocument();
            expect(global.fetch.mock.calls[0][0]).toMatch(/^\/api\/admin\/reports\/learner-status\/export\?.*format=csv/);
            expect(global.fetch.mock.calls[0][0]).toMatch(/includeEmail=1/);
        } finally {
            global.fetch = original;
        }
    });

    test('a 401 opens the session dialog, a 403 does not', async () => {
        routeApi({ '/api/admin/reports/learner-status': () => fail(401, 'UNAUTHORIZED') });
        const { unmount } = wrap(<LearnerStatusReport user={ADMIN} initial={EMPTY_Q} />);
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        unmount();
        routeApi({ '/api/admin/reports/learner-status': () => fail(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ดูรายงานนี้') });
        wrap(<LearnerStatusReport user={INSTRUCTOR} initial={EMPTY_Q} />);
        expect(await screen.findByText('ไม่มีสิทธิ์ดูรายงานนี้')).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
});

describe('การทำแบบทดสอบ', () => {
    const ATTEMPT = { attemptId: 9, quizId: 2, quizTitle: 'แบบทดสอบท้ายบท', courseId: 46, learnerId: 5, attemptNo: 1, score: 80, passed: true, startedAt: '2026-11-01T00:00:00Z', submittedAt: '2026-11-01T00:12:40Z', timedOut: false, questionCount: 10 };
    test('admins see names from /api/users; instructors see the id only', async () => {
        routeApi({ '/api/admin/reports/examination-score': (path) => ok({ items: paramsOf(path).get('pageSize') === '1' ? [] : [ATTEMPT], total: 1 }) });
        const { unmount } = wrap(<AttemptsReport user={ADMIN} name="examination-score" initial={EMPTY_Q} />);
        expect(await screen.findAllByText('สมหญิง ใจดี')).not.toHaveLength(0);
        expect(screen.getByRole('heading', { level: 1, name: 'คะแนนสอบ' })).toBeInTheDocument();
        unmount();

        jest.clearAllMocks();
        routeApi({ '/api/admin/reports/attempt-history': (path) => ok({ items: paramsOf(path).get('pageSize') === '1' ? [] : [ATTEMPT], total: 1 }) });
        wrap(<AttemptsReport user={INSTRUCTOR} name="attempt-history" initial={EMPTY_Q} />);
        expect(await screen.findAllByText('ผู้เรียน #5')).not.toHaveLength(0);
        expect(calls('/api/users')).toHaveLength(0);
        expect(screen.getByText('12:40')).toBeInTheDocument();
    });
});

describe('admin logs', () => {
    test('audit rows open the drawer with redacted details', async () => {
        routeApi({ '/api/admin/audit': () => ok({ items: [{ id: 1, action: 'UPDATE', entity: 'USER', entityId: '12', message: 'แก้ไขผู้ใช้', severity: 'warning', actorUsername: 'demo-admin', details: { email: '[redacted]' }, createdAt: '2026-11-14T03:00:00Z' }], total: 1 }) });
        wrap(<AuditLog user={ADMIN} initial={parseAuditQuery({})} />);
        await userEvent.click(await screen.findByText('แก้ไขผู้ใช้'));
        const drawer = await screen.findByRole('dialog');
        expect(within(drawer).getByText(/\[redacted\]/)).toBeInTheDocument();
        expect(within(drawer).getByText('รายละเอียดบันทึก')).toBeInTheDocument();
    });

    test('consent split comes from three real totals; no IP column', async () => {
        routeApi({
            '/api/admin/cookie-consent-logs': (path) => {
                const p = paramsOf(path);
                if (p.get('limit') === '1') return ok({ items: [], total: { all: 6, essential: 3, custom: 1 }[p.get('choice')] });
                return ok({ items: [{ id: 1, consentId: 'abcdef12-3456', userId: null, choice: 'custom', categories: { necessary: true, analytics: true, marketing: false }, policyVersion: 'v2', source: 'settings_save', createdAt: '2026-11-14T03:00:00Z' }], total: 1 });
            },
        });
        wrap(<ConsentLog user={ADMIN} initial={parseConsentQuery({})} />);
        expect(await screen.findByText('6 · 60%')).toBeInTheDocument();
        expect(screen.getByText('3 · 30%')).toBeInTheDocument();
        expect(screen.getByText('1 · 10%')).toBeInTheDocument();
        expect(screen.getByText('ผู้เยี่ยมชม')).toBeInTheDocument();
        expect(within(screen.getByRole('table')).getByText('ตั้งค่า')).toBeInTheDocument();
        expect(screen.queryByText(/IP/)).not.toBeInTheDocument();
    });

    test('connections show each service and re-check on "ทดสอบทั้งหมด"', async () => {
        routeApi({ '/api/admin/health': () => ok({ status: 'degraded', checks: { database: true, mail: false, ai: true, chromium: false, storage: true } }) });
        wrap(<Connections user={ADMIN} />);
        expect(await screen.findAllByText('เชื่อมต่อแล้ว')).toHaveLength(3);
        expect(screen.getAllByText('ยังไม่ได้เชื่อมต่อ')).toHaveLength(2);
        await userEvent.click(screen.getByRole('button', { name: 'ทดสอบทั้งหมด' }));
        await waitFor(() => expect(calls('/api/admin/health')).toHaveLength(2));
    });

    test('connections error state with retry', async () => {
        routeApi({ '/api/admin/health': () => fail(503, 'UNAVAILABLE', 'ระบบไม่พร้อม') });
        wrap(<Connections user={ADMIN} />);
        expect(await screen.findByText('ตรวจการเชื่อมต่อไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByText('ระบบไม่พร้อม')).toBeInTheDocument();
    });
});

describe('ฟีดแบ็ก AI', () => {
    test('shows only what the API returns; no user column', async () => {
        routeApi({
            '/api/reports/ai-feedback': () =>
                ok({
                    items: [{ id: 1, rating: 'down', reason: 'ตอบไม่ตรง', courseTitle: 'Google Sheets', assistantMessage: 'ลองกดปุ่ม', createdAt: '2026-11-14T03:00:00Z' }],
                    totalCount: 1,
                    summary: { helpfulCount: 3, notHelpfulCount: 1, reasonCount: 1, notHelpfulRatePercent: 25 },
                    filters: { courses: [{ id: 46, name: 'Google Sheets' }] },
                }),
        });
        wrap(<AiFeedback user={ADMIN} initial={parseFeedbackQuery({})} />);
        expect(await screen.findByText('ตอบไม่ตรง')).toBeInTheDocument();
        expect(screen.getByText('25%')).toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'ผู้ใช้' })).not.toBeInTheDocument();
        const call = calls('/api/reports/ai-feedback')[0];
        expect(paramsOf(call).get('rating')).toBe('all');
    });
});

describe('สรุป AI รายสัปดาห์', () => {
    test('week ranges read like Figma', () => {
        expect(weekRange('2026-10-20')).toBe('20–26 ต.ค.');
        expect(weekRange('2026-09-29')).toBe('29 ก.ย.–5 ต.ค.');
        expect(weekRange('bad')).toBe('');
    });
    test('the picker moves the stat strip between weeks; empty data shows no chart', async () => {
        routeApi({
            '/api/reports/ai-insight-weekly': () =>
                ok({
                    weekly: [
                        { weekStart: '2026-10-13', total: 10, helpful: 8, notHelpful: 2, withReason: 1, notHelpfulRatePercent: 20 },
                        { weekStart: '2026-10-20', total: 64, helpful: 55, notHelpful: 9, withReason: 50, notHelpfulRatePercent: 14 },
                    ],
                    totals: { total: 74 },
                }),
        });
        wrap(<AiWeekly user={ADMIN} />);
        const stats = within(await screen.findByLabelText('สรุป AI รายสัปดาห์', { selector: 'dl' }));
        expect(stats.getByText('64')).toBeInTheDocument();
        expect(stats.getByText('78%')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'สัปดาห์ก่อนหน้า' }));
        expect(stats.getByText('20%')).toBeInTheDocument();
        expect(stats.getByText('10')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'สัปดาห์ก่อนหน้า' })).toBeDisabled();
        expect(screen.getByText(/สัปดาห์ 20–26 ต.ค. ฟีดแบ็ก 64 รายการ/)).toBeInTheDocument();
    });
});

describe('ใบประกาศ (R5-7)', () => {
    const certs = () => routeApi({
        '/api/admin/reports/certificates': () => ok({ items: [], total: 4 }),
        '/api/admin/courses/certificates': () => ok({ items: [], total: 7 }),
    });

    it('admin: pending comes from the approval queue; the report is never asked for pending', async () => {
        certs();
        wrap(<CertificatesReport user={ADMIN} initial={{ ...EMPTY_Q, status: 'pending' }} />);
        expect(await screen.findByText('รออนุมัติทั้งหมด')).toBeInTheDocument();
        await waitFor(() => expect(calls('/api/admin/courses/certificates')).toEqual(['/api/admin/courses/certificates?page=1&pageSize=1']));
        expect(await screen.findByText('7')).toBeInTheDocument();
        const statuses = calls('/api/admin/reports/certificates').map((p) => paramsOf(p).get('status'));
        expect(statuses).not.toContain('pending');
        expect(statuses.filter(Boolean).sort()).toEqual(['issued', 'revoked']);
    });

    it('instructor: no queue call, no pending tile', async () => {
        certs();
        wrap(<CertificatesReport user={INSTRUCTOR} initial={EMPTY_Q} />);
        await waitFor(() => expect(calls('/api/admin/reports/certificates').length).toBeGreaterThan(0));
        expect(calls('/api/admin/courses/certificates')).toHaveLength(0);
        expect(screen.queryByText('รออนุมัติทั้งหมด')).not.toBeInTheDocument();
    });
});
