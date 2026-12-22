/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import BatchEnrolment from './BatchEnrolment';
import EnrolmentAdmin from './EnrolmentAdmin';
import LearnerStatus from './LearnerStatus';
import { csvCell, enrolFailure, parseBatchCsv, toCsv, toEnrolRow } from './model';

let mockParams = new URLSearchParams();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/admin-dashboard/learn/enrollment', useSearchParams: () => mockParams }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์', role: 'instructor' };
const COURSES = [{ id: 46, title: 'Google Sheets', categoryId: 22 }];
const ROUNDS = [{ id: 7, code: 'R-1', name: 'รอบ 1' }];
const ENROLMENTS = [
    { id: 101, userId: 1, cohort_id: 7, status: 'PENDING', enrolledAt: '2026-10-05T00:00:00Z', learner: { userId: 1, fullName: 'สมชาย ใจดี' } },
    { id: 102, userId: 2, cohort_id: 7, status: 'APPROVED', enrolledAt: '2026-10-06T00:00:00Z', learner: { userId: 2, fullName: 'วิภา รักษ์งาน' } },
    { id: 103, userId: 3, cohort_id: 7, status: 'REJECTED', enrolledAt: '2026-10-02T00:00:00Z', statusReason: 'เอกสารไม่ครบ', learner: { userId: 3, fullName: 'กมลวรรณ ศรีสุข' } },
];
const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

let calls;
function routeApi(handlers = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/admin/courses') return ok({ courses: COURSES });
        if (key === 'GET /api/categories') return ok([{ id: 22, name: 'สำนักงาน' }]);
        if (key === 'GET /api/admin/courses/46/rounds') return ok({ rounds: ROUNDS });
        if (key.startsWith('GET /api/enrollments?scope=all')) {
            // The server filters and pages; the fixture mimics the status filter only.
            const query = new URLSearchParams(key.split('?')[1]);
            const items = ENROLMENTS.filter((row) => !query.get('status') || row.status.toLowerCase() === query.get('status'));
            return ok({ items, page: Number(query.get('page')), pageSize: Number(query.get('pageSize')), total: items.length });
        }
        if (/learners\?page=1&pageSize=100$/.test(key)) return ok({ total: 2, learners: [
            { enrollmentId: 102, userId: 2, status: 'learning', progress: 40, lastActivityAt: null, user: { username: 'wipa', name: 'วิภา รักษ์งาน' } },
            { enrollmentId: 104, userId: 4, status: 'suspended', progress: 10, lastActivityAt: null, user: { username: 'anucha', name: 'อนุชา' } },
        ] });
        return fail(404, 'NOT_FOUND');
    });
}
const sent = (prefix) => calls.filter((c) => c.key.startsWith(prefix));
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => jest.clearAllMocks());

describe('model', () => {
    test('CSV parse: header, BOM, quotes, empty, invalid and duplicate rows', () => {
        const rows = parseBatchCsv('﻿username,name\r\nsomchai.j,สมชาย\r\n"wipa.r",วิภา\r\n\r\nbad name\r\nSOMCHAI.J\r\n');
        expect(rows.map((r) => [r.rowNo, r.username, r.result])).toEqual([
            [2, 'somchai.j', 'ok'],
            [3, 'wipa.r', 'ok'],
            [4, '', 'empty'],
            [5, 'bad name', 'invalid'],
            [6, 'SOMCHAI.J', 'duplicate'],
        ]);
        expect(rows[4].note).toBe('ซ้ำกับแถวที่ 2 ในไฟล์');
    });

    test('CSV export never lets a cell run as a formula', () => {
        expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
        expect(csvCell('+1')).toBe("'+1");
        expect(csvCell('-2')).toBe("'-2");
        expect(csvCell('@a')).toBe("'@a");
        expect(toCsv([['a', 'b,c']])).toBe('﻿a,"b,c"\r\n');
    });

    test('failures read in Thai (backend codes and legacy 404)', () => {
        expect(enrolFailure({ ok: false, status: 409, error: { code: 'ROUND_FULL' } })).toBe('รอบเต็มแล้ว');
        expect(enrolFailure({ ok: false, status: 404, error: { code: 'NOT_FOUND', message: 'User not found' } })).toBe('ไม่มีชื่อผู้ใช้นี้ในระบบ');
    });

    test('enrolment rows use fullName (privacy fix F15: no username / email)', () => {
        expect(toEnrolRow(ENROLMENTS[0], () => 'R-1 · รอบ 1')).toMatchObject({ id: '101', name: 'สมชาย ใจดี', roundName: 'R-1 · รอบ 1', status: 'PENDING' });
    });
});

describe('ลงทะเบียน', () => {
    test('rows, the "requests only" filter, and approve sends pending ids only', async () => {
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1 }) });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(screen.getByText(/จาก 3 /)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox', { name: 'เฉพาะที่ขอลงทะเบียน' }));
        expect(await screen.findByText(/จาก 1 /)).toBeInTheDocument();
        expect(sent('GET /api/enrollments').pop().key).toBe('GET /api/enrollments\?scope=all&page=1&pageSize=25&courseId=46&status=pending');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เฉพาะที่ขอลงทะเบียน' }));
        expect(await screen.findByText(/จาก 3 /)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'อนุมัติ' }));
        const dialog = await screen.findByRole('dialog', { name: 'อนุมัติการลงทะเบียน 1 คน' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'อนุมัติ 1 คน' }));
        await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
        expect(sent('PATCH')[0].body).toEqual({ ids: [101], status: 'enrolled' });
    });

    test('cancel confirms with the warning and calls the cancel route per enrolment', async () => {
        routeApi({ 'POST /api/enrollments/\\d+/cancel': () => ok({ success: true }) });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'ยกเลิกการลงทะเบียน' }));
        const dialog = await screen.findByRole('dialog', { name: 'ยกเลิกการลงทะเบียน 2 คน' });
        expect(within(dialog).getByText(/ผู้เรียนจะเข้าคอร์สนี้ไม่ได้/)).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ยกเลิกการลงทะเบียน 2 คน' }));
        await waitFor(() => expect(sent('POST /api/enrollments/')).toHaveLength(2));
        expect(sent('POST /api/enrollments/').map((c) => c.key)).toEqual(['POST /api/enrollments/101/cancel', 'POST /api/enrollments/102/cancel']);
    });

    test('the list shows the stored reason; reject needs one and sends it', async () => {
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1 }) });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        expect(await screen.findByText('เหตุผล: เอกสารไม่ครบ')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'ไม่อนุมัติ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ไม่อนุมัติการลงทะเบียน 1 คน' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ไม่อนุมัติ 1 คน' }));
        expect(await within(dialog).findByText('กรอกเหตุผลที่ปฏิเสธ')).toBeInTheDocument();
        expect(sent('PATCH')).toHaveLength(0);
        await userEvent.type(within(dialog).getByRole('textbox', { name: /เหตุผล/ }), 'รอบเต็ม');
        await userEvent.click(within(dialog).getByRole('button', { name: 'ไม่อนุมัติ 1 คน' }));
        await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
        expect(sent('PATCH')[0].body).toEqual({ ids: [101], status: 'rejected', reason: 'รอบเต็ม' });
    });

    test('add learners: pick from enrolment-candidates, enrolled in one round batch call', async () => {
        routeApi({
            'GET /api/admin/courses/46/enrolment-candidates\\?page=1&pageSize=25': () => ok({ total: 3, items: [
                { userId: 2, username: 'wipa', displayName: 'วิภา รักษ์งาน', groups: [], enrollment: { id: 102, status: 'learning', roundId: 7 } },
                { userId: 5, username: 'kamon', displayName: 'กมล วงศ์ดี', groups: [], enrollment: null },
                { userId: 6, username: 'ghost', displayName: 'ผู้ใช้ทดสอบ', groups: [], enrollment: { id: 9, status: 'cancelled', roundId: null } },
            ] }),
            'POST /api/enrollments/batch': (path, options) => ok({ dryRun: false, total: 2, rows: options.body.userKeys.map((key) => (key === 'ghost' ? { key, result: 'error', code: 'ROUND_FULL' } : { key, result: 'enrolled' })) }),
        });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('button', { name: 'ลงทะเบียนผู้เรียน' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลงทะเบียนผู้เรียน' });
        await userEvent.click(within(dialog).getByRole('combobox', { name: /รอบเรียน/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'R-1 · รอบ 1' }));
        expect(await within(dialog).findByRole('checkbox', { name: /วิภา รักษ์งาน/ })).toBeDisabled();
        await userEvent.click(within(dialog).getByRole('checkbox', { name: /กมล วงศ์ดี/ }));
        await userEvent.click(within(dialog).getByRole('checkbox', { name: /ผู้ใช้ทดสอบ/ }));
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลงทะเบียน 2 คน' }));
        expect(await within(dialog).findByText('ลงทะเบียนแล้ว 1 คน · ไม่สำเร็จ 1 คน')).toBeInTheDocument();
        expect(within(dialog).getByText('รอบเต็มแล้ว')).toBeInTheDocument();
        expect(sent('POST /api/enrollments/batch')[0].body).toEqual({ courseId: 46, cohortId: 7, userKeys: ['kamon', 'ghost'], dryRun: false });
    });

    test('no course is chosen for the operator: the table asks first, and the choice goes to the URL', async () => {
        mockParams = new URLSearchParams();
        window.history.replaceState(null, '', '/admin-dashboard/learn/enrollment');
        routeApi();
        wrap(<EnrolmentAdmin user={ADMIN} />);
        expect(await screen.findByText('เลือกคอร์สก่อน แล้วจึงดูและจัดการการลงทะเบียน')).toBeInTheDocument();
        expect(sent('GET /api/enrollments')).toHaveLength(0);
        expect(screen.getByRole('button', { name: 'ลงทะเบียนผู้เรียน' })).toBeDisabled();
        await userEvent.click(screen.getByRole('combobox', { name: /คอร์ส/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'Google Sheets' }));
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox', { name: 'เฉพาะที่ขอลงทะเบียน' }));
        await waitFor(() => expect(window.location.search).toBe('?course=46&requests=1'));
    });

    test('filters come back from the URL', async () => {
        mockParams = new URLSearchParams('course=46&requests=1');
        routeApi();
        wrap(<EnrolmentAdmin user={ADMIN} />);
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: 'เฉพาะที่ขอลงทะเบียน' })).toBeChecked();
        expect(screen.getByText(/จาก 1 /)).toBeInTheDocument();
        mockParams = new URLSearchParams();
    });

    test('the confirm lists every skipped row with its reason; only eligible ids are sent', async () => {
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1, skipped: [] }) });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'อนุมัติ' }));
        const dialog = await screen.findByRole('dialog', { name: 'อนุมัติการลงทะเบียน 1 คน' });
        expect(within(dialog).getByText('รายการที่ข้าม')).toBeInTheDocument();
        expect(within(dialog).getAllByText(/อนุมัติได้เฉพาะคำขอที่รออนุมัติ/).length).toBe(2);
        await userEvent.click(within(dialog).getByRole('button', { name: 'อนุมัติ 1 คน' }));
        await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
        expect(sent('PATCH')[0].body).toEqual({ ids: [101], status: 'enrolled' });
    });

    test('the result toast names each person the server skipped, with its reason', async () => {
        routeApi({
            'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 0, skipped: [
                { id: 101, from: 'pending', reason: 'INSTRUCTOR_PENDING_ONLY' },
                { id: 999, from: 'enrolled', reason: 'INVALID_TRANSITION' },
                { id: 102, from: 'enrolled', reason: 'NEW_CODE' },
                { id: 103, from: 'rejected', reason: 'INVALID_TRANSITION' },
            ] }),
        });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'อนุมัติ' }));
        const dialog = await screen.findByRole('dialog', { name: 'อนุมัติการลงทะเบียน 1 คน' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'อนุมัติ 1 คน' }));
        const toast = await screen.findByText(/^ข้าม 4 คน: /);
        expect(toast).toHaveTextContent('สมชาย ใจดี · อาจารย์จัดการได้เฉพาะคำขอที่รออนุมัติ');
        expect(toast).toHaveTextContent('#999 · เปลี่ยนสถานะนี้ไม่ได้จากสถานะปัจจุบัน');
        expect(toast).toHaveTextContent('วิภา รักษ์งาน · เซิร์ฟเวอร์ไม่ทำรายการนี้');
        expect(toast).toHaveTextContent('และอีก 1 คน');
    });

    test('paging and search are server-side: page, pageSize and q go to the API; a page past the end falls back to the last', async () => {
        mockParams = new URLSearchParams('course=46&page=9');
        routeApi({
            'GET /api/enrollments\\?scope=all&page=9.*': () => ok({ items: [], page: 9, pageSize: 25, total: 30 }),
            'GET /api/enrollments\\?scope=all&page=2.*': () => ok({ items: [ENROLMENTS[1]], page: 2, pageSize: 25, total: 30 }),
        });
        wrap(<EnrolmentAdmin user={ADMIN} />);
        expect(await screen.findByText('วิภา รักษ์งาน')).toBeInTheDocument();
        expect(screen.getByText(/จาก 30 /)).toBeInTheDocument();
        expect(sent('GET /api/enrollments').map((c) => c.key)).toEqual([
            'GET /api/enrollments\?scope=all&page=9&pageSize=25&courseId=46',
            'GET /api/enrollments\?scope=all&page=2&pageSize=25&courseId=46',
        ]);
        await waitFor(() => expect(window.location.search).toBe('?course=46&page=2'));
        mockParams = new URLSearchParams();
    });

    test('load error shows the red box with retry', async () => {
        routeApi({ 'GET /api/enrollments\\?scope=all.*': () => fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง') });
        wrap(<EnrolmentAdmin user={ADMIN} initialCourse="46" />);
        expect(await screen.findByText('โหลดรายชื่อผู้ลงทะเบียนไม่สำเร็จ')).toBeInTheDocument();
    });
});

describe('สถานะผู้เรียน', () => {
    test('admin: suspend only applies to non-suspended learners', async () => {
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1 }) });
        wrap(<LearnerStatus user={ADMIN} initialCourse="46" />);
        expect(await screen.findByText('วิภา รักษ์งาน')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'ระงับสิทธิ์' }));
        const dialog = await screen.findByRole('dialog', { name: 'ระงับสิทธิ์ผู้เรียน 1 คน' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ระงับสิทธิ์ 1 คน' }));
        await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
        expect(sent('PATCH')[0].body).toEqual({ ids: [102], status: 'suspended' });
    });

    test('instructor: same list (API scoped), actions disabled, no admin-only calls', async () => {
        routeApi();
        wrap(<LearnerStatus user={INSTRUCTOR} initialCourse="46" />);
        expect(await screen.findByText('วิภา รักษ์งาน')).toBeInTheDocument();
        expect(sent('GET /api/enrollments')).toHaveLength(0);
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        expect(screen.getByRole('button', { name: 'ระงับสิทธิ์' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'คืนสิทธิ์' })).toBeDisabled();
    });
    test('no course is preselected: the table asks first', async () => {
        routeApi();
        wrap(<LearnerStatus user={ADMIN} />);
        expect(await screen.findByText('เลือกคอร์สก่อน แล้วจึงดูและจัดการการลงทะเบียน')).toBeInTheDocument();
        expect(sent('GET /api/admin/courses/46')).toHaveLength(0);
    });
});

describe('ลงทะเบียนแบบกลุ่ม', () => {
    test('check runs a dry run (nothing saved), confirm sends the list once', async () => {
        routeApi({
            'POST /api/enrollments/batch': (path, options) => ok({
                dryRun: options.body.dryRun,
                total: options.body.userKeys.length,
                rows: options.body.userKeys.map((key) => (key === 'full.one' ? { key, result: 'error', code: 'ROUND_FULL' } : { key, result: 'enrolled' })),
            }),
        });
        wrap(<BatchEnrolment user={ADMIN} />);
        await userEvent.click(await screen.findByRole('button', { name: 'ตรวจไฟล์' }));
        // Course and round are both explicit: nothing is preselected.
        expect(screen.getAllByText('เลือกคอร์ส').length).toBeGreaterThan(0);
        expect(sent('POST /api/enrollments/batch')).toHaveLength(0);
        await userEvent.click(screen.getByRole('combobox', { name: /^คอร์ส/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'Google Sheets' }));
        expect(screen.getAllByText('เลือกรอบเรียน').length).toBeGreaterThan(1);
        await userEvent.click(screen.getByRole('combobox', { name: /รอบเรียน/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'R-1 · รอบ 1' }));
        const file = new File(['username\nsomchai.j\nfull.one\nsomchai.j\n'], 'staff.csv', { type: 'text/csv' });
        file.text = () => Promise.resolve('username\nsomchai.j\nfull.one\nsomchai.j\n');
        await userEvent.upload(document.querySelector('input[type=file]'), file);
        await userEvent.click(screen.getByRole('button', { name: 'ตรวจไฟล์' }));
        expect(await screen.findByText('ซ้ำกับแถวที่ 2 ในไฟล์')).toBeInTheDocument();
        expect(screen.getByText('รอบเต็มแล้ว')).toBeInTheDocument();
        expect(sent('POST /api/enrollments/batch')[0].body).toEqual({ courseId: 46, cohortId: 7, userKeys: ['somchai.j', 'full.one'], dryRun: true });
        await userEvent.click(screen.getByRole('button', { name: 'ลงทะเบียน 1 คน' }));
        const dialog = await screen.findByRole('dialog', { name: 'ยืนยันลงทะเบียนแบบกลุ่ม 1 คน' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลงทะเบียน 1 คน' }));
        expect(await screen.findByText('ลงทะเบียนสำเร็จ 1 คน')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ดาวน์โหลดแถวที่ผิดพลาด (2)' })).toBeInTheDocument();
        expect(sent('POST /api/enrollments/batch')).toHaveLength(2);
        expect(sent('POST /api/enrollments/batch')[1].body).toEqual({ courseId: 46, cohortId: 7, userKeys: ['somchai.j'], dryRun: false });
    });
});
