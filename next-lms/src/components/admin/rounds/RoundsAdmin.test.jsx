/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import RoundsAdmin from './RoundsAdmin';

// Typing in many fields is slow when the whole suite runs in parallel.
jest.setTimeout(20000);

let mockParams = new URLSearchParams();
const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/course/46/rounds',
    useSearchParams: () => mockParams,
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์ สาธิต', role: 'instructor' };
const COURSE = { id: 46, courseCode: 'GS-OPEN', title: 'Google Sheets', authoringType: 'CLASSROOM', authoringStatus: 'active', authoringVisibility: 'public', authoringApproval: 'auto', authoringCertificate: 'none', description: 'x', instructorIds: [37] };
const EXAM_COURSE = { ...COURSE, id: 252, authoringType: 'EXAM', preTestConfig: { examSetId: 5 }, postTestConfig: null };
const ROUND = { id: 7, code: 'R-1', name: 'รอบ 1', detail: 'd', registration_start: null, registration_end: null, start_at: null, end_at: null, max_learners: 2, authoringStatus: 'active', authoringVisibility: 'public', groupIds: null, seatsTaken: 3 };
const LEARNERS = [
    { enrollmentId: 11, userId: 1, status: 'pending', progress: 0, lastActivityAt: null, user: { username: 'somchai', name: 'สมชาย ใจดี' } },
    { enrollmentId: 12, userId: 2, status: 'learning', progress: 45, lastActivityAt: null, user: { username: 'wipa', name: 'วิภา รักษ์งาน' } },
    { enrollmentId: 13, userId: 3, status: 'suspended', progress: 10, lastActivityAt: null, user: { username: 'anucha', name: 'อนุชา พิมพ์ทอง' } },
];

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, field = null) => Promise.resolve({ ok: false, status, data: null, error: { status, code, message: 'English', field } });

let calls;
function routeApi(handlers = {}, course = COURSE) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (/^GET \/api\/admin\/courses\/\d+$/.test(key)) return ok({ course });
        if (/^GET \/api\/admin\/courses\/\d+\/rounds$/.test(key)) return ok({ rounds: [ROUND] });
        if (/^GET \/api\/admin\/courses\/\d+\/rounds\/7$/.test(key)) return ok({ round: { ...ROUND, examConfig: course.authoringType === 'EXAM' ? { examSetId: 9 } : null } });
        if (/learners\?page=1&pageSize=25$/.test(key)) return ok({ total: 3, learners: LEARNERS });
        if (/^POST .*\/qr$/.test(key)) return ok({ url: '/enroll/qr/confirm?token=abc', path: '/enroll/qr/confirm?token=abc', expiresInSeconds: 604800 });
        if (key === 'GET /api/groups') return ok([{ id: 5, name: 'ฝ่ายขาย', isActive: true }]);
        if (key === 'GET /api/admin/question-bank/exam-sets') return ok({ items: [{ id: 9, title: 'ชุดสอบ A', courseId: 252, questionCount: 10 }] });
        return fail(404, 'NOT_FOUND');
    });
}
const sent = (prefix) => calls.filter((c) => c.key.startsWith(prefix));
const renderPage = (user = ADMIN, courseId = '46') => render(<ToastProvider><RoundsAdmin user={user} courseId={courseId} /></ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
    mockParams = new URLSearchParams();
    window.scrollTo = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
});

describe('round list', () => {
    test('rows with seatsTaken from the API; a round with learners cannot be deleted', async () => {
        routeApi();
        renderPage();
        expect(await screen.findByText('R-1')).toBeInTheDocument();
        expect(await screen.findByText('3 / 2')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /ตัวเลือกของ R-1/ }));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบรอบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบรอบนี้ไม่ได้ เพราะมีผู้เรียนลงทะเบียนอยู่' });
        expect(within(dialog).getByText('3 คน')).toBeInTheDocument();
        expect(sent('DELETE')).toHaveLength(0);
        expect(calls.some((c) => c.key.includes('/learners'))).toBe(false);
    });

    test('a round whose enrolments are all cancelled (seatsTaken 0) can be deleted', async () => {
        routeApi({
            'GET /api/admin/courses/46/rounds': () => ok({ rounds: [{ ...ROUND, seatsTaken: 0 }] }),
            'DELETE /api/admin/courses/46/rounds/7': () => ok({ success: true }),
        });
        renderPage();
        expect(await screen.findByText('0 / 2')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /ตัวเลือกของ R-1/ }));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบรอบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบรอบนี้' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลบรอบ' }));
        await waitFor(() => expect(sent('DELETE /api/admin/courses/46/rounds/7')).toHaveLength(1));
    });

    test('empty and error states', async () => {
        routeApi({ 'GET /api/admin/courses/46/rounds': () => ok({ rounds: [] }) });
        const { unmount } = renderPage();
        expect(await screen.findByText('ยังไม่มีรอบเรียน')).toBeInTheDocument();
        unmount();
        routeApi({ 'GET /api/admin/courses/46/rounds': () => fail(500, 'INTERNAL_ERROR') });
        renderPage();
        expect(await screen.findByText('โหลดรอบเรียนไม่สำเร็จ')).toBeInTheDocument();
    });

    test('an instructor on someone else\'s course gets the own-only message', async () => {
        routeApi({ 'GET /api/admin/courses/46': () => fail(403, 'COURSE_FORBIDDEN') });
        renderPage(INSTRUCTOR);
        expect(await screen.findByText('คุณจัดการได้เฉพาะคอร์สที่คุณสร้าง')).toBeInTheDocument();
    });

    test('close a round sends only the status change', async () => {
        routeApi({ 'PATCH /api/admin/courses/46/rounds/7': () => ok({ round: ROUND }) });
        renderPage();
        await screen.findByText('R-1');
        await userEvent.click(screen.getByRole('button', { name: /ตัวเลือกของ R-1/ }));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ปิดใช้งานรอบ' }));
        await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
        expect(sent('PATCH')[0].body).toEqual({ status: 'inactive' });
        expect(await screen.findByText('ปิดใช้งานรอบแล้ว')).toBeInTheDocument();
    });
});

describe('round form', () => {
    test('required fields are flagged and nothing is sent', async () => {
        mockParams = new URLSearchParams('new=1');
        routeApi();
        renderPage();
        await screen.findByRole('heading', { name: 'เพิ่มรอบเรียน' });
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกรอบเรียน' }));
        expect(await screen.findByText('กรอกรหัสรอบ ไม่เกิน 100 ตัวอักษร')).toBeInTheDocument();
        expect(screen.getByText('บันทึกไม่ได้ ต้องแก้ 3 ช่อง')).toBeInTheDocument();
        expect(sent('POST')).toHaveLength(0);
    });

    test('create posts the round; a duplicate code comes back on the field in Thai', async () => {
        mockParams = new URLSearchParams('new=1');
        routeApi({ 'POST /api/admin/courses/46/rounds': () => fail(400, 'ROUND_CODE_EXISTS', 'code') });
        renderPage();
        await screen.findByRole('heading', { name: 'เพิ่มรอบเรียน' });
        await userEvent.type(screen.getByLabelText(/รหัสรอบ/), 'R-1');
        await userEvent.type(screen.getByLabelText(/ชื่อรอบ/), 'รอบใหม่');
        await userEvent.type(screen.getByRole('textbox', { name: /รายละเอียดรอบ/ }), 'รายละเอียด');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกรอบเรียน' }));
        expect(await screen.findByText('รหัสรอบนี้ถูกใช้แล้วในคอร์สนี้')).toBeInTheDocument();
        expect(sent('POST /api/admin/courses/46/rounds')[0].body).toMatchObject({ code: 'R-1', name: 'รอบใหม่', registrationStart: null, maxLearners: null, status: 'active', certificate: 'none', groupIds: [] });

        routeApi({ 'POST /api/admin/courses/46/rounds': () => ok({ round: { id: 9 } }, 201) });
        await userEvent.clear(screen.getByLabelText(/รหัสรอบ/));
        await userEvent.type(screen.getByLabelText(/รหัสรอบ/), 'R-9');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกรอบเรียน' }));
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/learn/course/46/rounds'));
    });

    test('groups are admin-only: an instructor never calls /api/groups', async () => {
        mockParams = new URLSearchParams('new=1');
        routeApi();
        renderPage(INSTRUCTOR);
        await screen.findByRole('heading', { name: 'เพิ่มรอบเรียน' });
        expect(sent('GET /api/groups')).toHaveLength(0);
        expect(screen.getByRole('combobox', { name: /จำกัดเฉพาะกลุ่ม/ })).toBeDisabled();
    });
});

describe('round learners', () => {
    test('statuses, QR link, and bulk approve of pending only', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1 }) });
        renderPage();
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
        const table = screen.getByRole('table', { name: 'ผู้เรียนในรอบ' });
        expect(within(table).getByText('รออนุมัติ')).toBeInTheDocument();
        expect(within(table).getByText('ระงับสิทธิ์')).toBeInTheDocument();
        expect(await screen.findByRole('img', { name: 'คิวอาร์โค้ดลงทะเบียนรอบนี้' })).toBeInTheDocument();
        expect(screen.getByDisplayValue(/\/enroll\/qr\/confirm\?token=abc$/)).toBeInTheDocument();

        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'อนุมัติ' }));
        const dialog = await screen.findByRole('dialog', { name: 'อนุมัติ 1 คน' });
        expect(within(dialog).getByText('2 คนที่สถานะไม่ตรง')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'อนุมัติ 1 คน' }));
        await waitFor(() => expect(sent('PATCH /api/admin/enrollments/status')).toHaveLength(1));
        expect(sent('PATCH /api/admin/enrollments/status')[0].body).toEqual({ ids: [11], status: 'enrolled' });
    });

    test('search and status filter go to the server', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi({ 'GET .*learners\\?page=1&pageSize=25&q=wipa': () => ok({ total: 1, learners: [LEARNERS[1]] }) });
        renderPage();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.type(screen.getByRole('searchbox'), 'wipa');
        await waitFor(() => expect(calls.some((c) => c.key.endsWith('learners?page=1&pageSize=25&q=wipa'))).toBe(true));
        await waitFor(() => expect(screen.queryByText('สมชาย ใจดี')).not.toBeInTheDocument());
        expect(screen.getByText('วิภา รักษ์งาน')).toBeInTheDocument();
    });

    test('reject needs a reason, which is sent to the API', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi({ 'PATCH /api/admin/enrollments/status': () => ok({ success: true, updated: 1 }) });
        renderPage();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('button', { name: /ตัวเลือกของ สมชาย ใจดี/ }));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ไม่อนุมัติ' }));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getAllByRole('button').pop();
        await userEvent.click(confirm);
        expect(await within(dialog).findByText('กรอกเหตุผลที่ปฏิเสธ')).toBeInTheDocument();
        expect(sent('PATCH')).toHaveLength(0);
        await userEvent.type(within(dialog).getByRole('textbox', { name: /เหตุผล/ }), 'เอกสารไม่ครบ');
        await userEvent.click(confirm);
        await waitFor(() => expect(sent('PATCH /api/admin/enrollments/status')).toHaveLength(1));
        expect(sent('PATCH /api/admin/enrollments/status')[0].body).toEqual({ ids: [11], status: 'rejected', reason: 'เอกสารไม่ครบ' });
    });

    test('สร้างใหม่ asks first, then regenerates (older links stop working)', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi();
        renderPage();
        await screen.findByDisplayValue(/token=abc$/);
        expect(sent('POST /api/admin/courses/46/rounds/7/qr')[0].body).toBeUndefined();
        await userEvent.click(screen.getByRole('button', { name: 'สร้างใหม่' }));
        const dialog = await screen.findByRole('dialog', { name: 'สร้างลิงก์ลงทะเบียนใหม่' });
        expect(within(dialog).getByText(/ลิงก์และคิวอาร์โค้ดเดิมจะใช้ไม่ได้ทันที/)).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'สร้างลิงก์ใหม่' }));
        await waitFor(() => expect(sent('POST /api/admin/courses/46/rounds/7/qr').some((c) => c.body?.regenerate === true)).toBe(true));
        expect(await screen.findByText('สร้างลิงก์ใหม่แล้ว')).toBeInTheDocument();
    });

    test('instructors may approve or reject requests; the rest stays admin-only', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi();
        renderPage(INSTRUCTOR);
        await screen.findByText('สมชาย ใจดี');
        expect(sent('GET /api/enrollments')).toHaveLength(0);
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        expect(screen.getByRole('button', { name: 'อนุมัติ' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'ไม่อนุมัติ' })).toBeEnabled();
        for (const name of ['ระงับสิทธิ์', 'คืนสิทธิ์', 'นำออกจากรอบ']) {
            expect(screen.getByRole('button', { name })).toBeDisabled();
        }
    });

    test('EXAM course: reset results confirms, then resets each chosen exam set', async () => {
        mockParams = new URLSearchParams('learners=7');
        routeApi({ 'POST /api/admin/courses/252/rounds/7/results/reset': () => ok({ success: true }) }, EXAM_COURSE);
        routeApi({
            'POST /api/admin/courses/252/rounds/7/results/reset': () => ok({ success: true }),
            'GET .*learners\\?page=1&pageSize=25': () => ok({ total: 3, learners: LEARNERS.map((row) => ({ ...row, scores: { exam: row.enrollmentId === 12 ? 92 : null, preTest: null, postTest: null } })) }),
        }, EXAM_COURSE);
        renderPage(ADMIN, '252');
        await screen.findByText('วิภา รักษ์งาน');
        expect(screen.getByRole('columnheader', { name: 'คะแนนสอบ' })).toBeInTheDocument();
        expect(screen.getByText('92 / 100')).toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'ความคืบหน้า' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /ตัวเลือกของ วิภา รักษ์งาน/ }));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'รีเซ็ตผลสอบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'รีเซ็ตผลสอบของ วิภา รักษ์งาน' });
        await userEvent.click(within(dialog).getByRole('checkbox', { name: 'แบบทดสอบก่อนเรียน' }));
        expect(within(dialog).getByRole('checkbox', { name: 'แบบทดสอบหลังเรียน' })).toBeDisabled();
        await userEvent.click(within(dialog).getByRole('button', { name: 'รีเซ็ตผลสอบ' }));
        await waitFor(() => expect(sent('POST /api/admin/courses/252/rounds/7/results/reset')).toHaveLength(2));
        expect(sent('POST /api/admin/courses/252/rounds/7/results/reset').map((c) => c.body)).toEqual([
            { confirm: true, enrollmentId: 12, examSetId: 9 },
            { confirm: true, enrollmentId: 12, examSetId: 5 },
        ]);
        expect(await screen.findByText('รีเซ็ตผลสอบแล้ว')).toBeInTheDocument();
    });
});
