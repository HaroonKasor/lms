/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import CourseListView from './CourseListView';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/course',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์ สาธิต', role: 'instructor' };

const course = (over = {}) => ({
    id: 10,
    courseCode: 'SAF-001',
    title: 'ความปลอดภัยในที่ทำงาน',
    categoryId: 22,
    authoringType: 'CLASSROOM',
    authoringStatus: 'active',
    authoringVisibility: 'public',
    authoringApproval: 'auto',
    authoringCertificate: 'none',
    description: 'รายละเอียด',
    instructorIds: [37],
    cohorts: [],
    ...over,
});
const COURSES = [
    course(),
    course({ id: 11, courseCode: 'PDP-014', title: 'PDPA สำหรับพนักงาน', authoringStatus: 'inactive' }),
    course({ id: 12, courseCode: 'XLS-003', title: 'Excel เบื้องต้น', authoringApproval: null, authoringCertificate: null, authoringStatus: 'inactive', authoringVisibility: 'hidden' }),
];
const CATEGORIES = [{ id: 22, name: 'ความปลอดภัย', isActive: true }];

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/admin/courses' && path.includes('?')) {
            // Server paging (4b item 7): filter like the API does.
            const p = new URLSearchParams(path.split('?')[1]);
            const q = (p.get('q') || '').toLowerCase();
            const list = COURSES.filter((c) => (!q || `${c.courseCode} ${c.title}`.toLowerCase().includes(q))
                && (!p.get('status') || c.authoringStatus === p.get('status'))
                && (!p.get('type') || c.authoringType === p.get('type')));
            const size = Number(p.get('pageSize') || 25);
            const page = Number(p.get('page') || 1);
            return ok({ courses: list.slice((page - 1) * size, page * size), total: list.length, page, pageSize: size });
        }
        if (key === 'GET /api/admin/courses') return ok({ courses: COURSES });
        if (key === 'GET /api/categories') return ok(CATEGORIES);
        return fail(404, 'NOT_FOUND');
    });
}

function renderList(user = ADMIN) {
    return render(
        <ToastProvider>
            <CourseListView user={user} params={new URLSearchParams()} />
        </ToastProvider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard/learn/course');
});

describe('course list — the four states', () => {
    test('loading keeps the header and shows skeleton rows (no "loading" text)', async () => {
        let resolve;
        apiFetch.mockImplementation((path) => (path.startsWith('/api/admin/courses') ? new Promise((r) => { resolve = r; }) : ok(CATEGORIES)));
        renderList();
        const table = screen.getByRole('table', { name: 'รายการคอร์ส' });
        expect(table).toHaveAttribute('aria-busy', 'true');
        expect(within(table).getByRole('columnheader', { name: /ชื่อคอร์ส/ })).toBeInTheDocument();
        await act(async () => resolve({ ok: true, status: 200, data: { courses: [] } }));
    });

    test('ready: rows with type, status and registration', async () => {
        routeApi();
        renderList();
        expect(await screen.findByText('ความปลอดภัยในที่ทำงาน')).toBeInTheDocument();
        expect(screen.getByText(/จาก 3 /)).toBeInTheDocument(); // the total sits in the footer with the pager
        expect(screen.getAllByText('ห้องเรียน').length).toBeGreaterThan(0);
        expect(within(screen.getByRole('table')).getByText('ร่าง')).toBeInTheDocument();
        expect(within(screen.getByRole('table')).getAllByText('ยังไม่มีรอบ').length).toBe(3);
    });

    test('empty: "ยังไม่มีคอร์ส" with a create action', async () => {
        routeApi({ 'GET /api/admin/courses': () => ok({ courses: [] }) });
        renderList();
        expect(await screen.findByText('ยังไม่มีคอร์ส')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เพิ่มคอร์ส' })).toHaveAttribute('href', '/admin-dashboard/learn/course?new=1');
    });

    test('error: red box with retry that reloads', async () => {
        let calls = 0;
        routeApi({ 'GET /api/admin/courses': () => { calls += 1; return calls === 1 ? fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง') : ok({ courses: COURSES }); } });
        renderList();
        expect(await screen.findByText('โหลดข้อมูลไม่สำเร็จ')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ความปลอดภัยในที่ทำงาน')).toBeInTheDocument();
    });

    test('server paging: the query goes to the API with page and pageSize', async () => {
        routeApi();
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' }), 'PDP');
        await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/q=PDP.*page=1&pageSize=10/), expect.anything()));
        expect(await screen.findByText('PDPA สำหรับพนักงาน')).toBeInTheDocument();
        expect(screen.queryByText('ความปลอดภัยในที่ทำงาน')).not.toBeInTheDocument();
    });

    test('filtered to nothing: "ไม่พบผลที่ตรงกับ …" and clear filters', async () => {
        routeApi();
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาคอร์ส' }), 'ปฐมนิเทศ');
        expect(await screen.findByText('ไม่พบผลที่ตรงกับ “ปฐมนิเทศ”')).toBeInTheDocument();
        await userEvent.click(screen.getAllByRole('button', { name: 'ล้างตัวกรอง' })[0]);
        expect(await screen.findByText('ความปลอดภัยในที่ทำงาน')).toBeInTheDocument();
    });
});

describe('bulk actions', () => {
    test('all three actions are always shown; publish is disabled when nothing selected can be published', async () => {
        routeApi();
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.click(screen.getByRole('checkbox', { name: /ความปลอดภัยในที่ทำงาน/ }));
        expect(screen.getByRole('button', { name: 'เผยแพร่' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'ซ่อน' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'ลบ' })).toBeEnabled();
    });

    test('publish confirms with a count, skips drafts, and PATCHes the full publishing set', async () => {
        const patches = [];
        routeApi({ 'PATCH /api/admin/courses/\\d+': (path, options) => { patches.push([path, options.body]); return ok({ course: {} }); } });
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'เผยแพร่' }));
        const dialog = await screen.findByRole('dialog', { name: 'เผยแพร่ 1 คอร์ส' });
        expect(within(dialog).getByText('2 คอร์สที่ยังกรอกไม่ครบหรือเผยแพร่อยู่แล้ว')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'เผยแพร่ 1 คอร์ส' }));
        await waitFor(() => expect(patches).toHaveLength(1));
        expect(patches[0][0]).toBe('/api/admin/courses/11');
        expect(patches[0][1]).toMatchObject({ status: 'active', visibility: 'public', approval: 'auto', certificate: 'none' });
        expect(await screen.findByText('เผยแพร่แล้ว 1 คอร์ส')).toBeInTheDocument();
    });

    test('bulk delete runs one request at a time and reports blocked courses', async () => {
        const order = [];
        routeApi({
            'DELETE /api/admin/courses/\\d+': (path) => {
                order.push(path);
                return path.endsWith('/10') ? fail(400, 'COURSE_HAS_ENROLMENTS', 'Courses with enrolments cannot be deleted.') : ok({ success: true });
            },
        });
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'ลบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบ 3 คอร์ส' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลบ 3 คอร์ส' }));
        await waitFor(() => expect(order).toHaveLength(3));
        expect(await screen.findByText('ลบแล้ว 2 คอร์ส')).toBeInTheDocument();
        expect(screen.getByText(/ทำไม่สำเร็จ 1 คอร์ส/)).toBeInTheDocument();
    });
});

describe('row delete', () => {
    test('a course with enrolments ends in the "cannot delete" dialog', async () => {
        routeApi({ 'DELETE /api/admin/courses/\\d+': () => fail(400, 'COURSE_HAS_ENROLMENTS') });
        renderList();
        await screen.findByText('ความปลอดภัยในที่ทำงาน');
        await userEvent.click(screen.getAllByRole('button', { name: /ความปลอดภัยในที่ทำงาน/ }).find((b) => b.getAttribute('aria-haspopup')));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบคอร์ส' }));
        const confirm = await screen.findByRole('dialog', { name: 'ลบคอร์สนี้' });
        await userEvent.click(within(confirm).getByRole('button', { name: 'ลบคอร์ส' }));
        expect(await screen.findByRole('dialog', { name: 'ลบคอร์สนี้ไม่ได้ เพราะมีผู้เรียนลงทะเบียนอยู่' })).toBeInTheDocument();
    });
});

describe('instructor', () => {
    test('shows exactly what the API returns (the server filters to own courses) and still offers create', async () => {
        routeApi({ 'GET /api/admin/courses': () => ok({ courses: [COURSES[0]] }) });
        renderList(INSTRUCTOR);
        expect(await screen.findByText(/จาก 1 /)).toBeInTheDocument();
        expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/admin\/courses\?.*page=1&pageSize=10/), expect.anything());
        expect(screen.getByRole('link', { name: 'สร้างคอร์ส' })).toBeInTheDocument();
        // Admin-only sidebar items are not shown to an instructor.
        expect(screen.queryByRole('link', { name: 'ผู้ใช้' })).not.toBeInTheDocument();
    });
});
