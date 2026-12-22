/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import UserForm from './UserForm';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/manage-user/create',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const GROUPS = [
    { id: 101, code: 'ADMINISTRATOR', name: 'Administrator', roleCode: 'ADMIN' },
    { id: 102, code: 'INSTRUCTOR', name: 'Instructor', roleCode: 'INSTRUCTOR' },
    { id: 103, code: 'LEARNER', name: 'Learner', roleCode: 'LEARNER' },
];
const SOMCHAI = { id: 7, username: 'somchai.j', email: 'somchai@example.test', fullName: 'สมชาย ใจดี', phone: '0812345678', avatar: '/uploads/s.png', role: 'learner', groups: ['LEARNER'], status: 'active' };

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

function routeApi(handlers = {}, users = [SOMCHAI]) {
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/users') return ok(users);
        if (key === 'GET /api/admin/users/trash') return ok({ items: [], total: 0 });
        if (key === 'GET /api/groups') return ok(GROUPS);
        return fail(404, 'NOT_FOUND');
    });
}

const renderForm = (props) =>
    render(
        <ToastProvider>
            <UserForm user={ADMIN} {...props} />
        </ToastProvider>,
    );

// Long typing flows; the default 5 s is too tight when the whole suite runs in parallel.
jest.setTimeout(20000);

beforeEach(() => jest.clearAllMocks());

describe('create', () => {
    test('errors show under each field, in Thai, and nothing is sent', async () => {
        routeApi();
        renderForm({ mode: 'create' });
        await userEvent.type(screen.getByLabelText(/^ชื่อผู้ใช้/), 'a b');
        await userEvent.type(screen.getByLabelText(/^อีเมล/), 'x@');
        await userEvent.type(screen.getByLabelText(/^รหัสผ่าน/), 'abcdefgh');
        await userEvent.type(screen.getByLabelText(/^ยืนยันรหัสผ่าน/), 'abcdefgx');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกผู้ใช้' }));
        expect(await screen.findByText('ชื่อผู้ใช้ใช้ได้ A-Z a-z 0-9 . _ - ยาว 3-50 ตัว')).toBeInTheDocument();
        expect(screen.getByText('รูปแบบอีเมลไม่ถูกต้อง')).toBeInTheDocument();
        expect(screen.getByText('กรอกชื่อ-นามสกุล')).toBeInTheDocument();
        expect(screen.getByText('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข')).toBeInTheDocument();
        expect(screen.getByText('รหัสผ่านไม่ตรงกัน')).toBeInTheDocument();
        expect(apiFetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(0);
        expect(screen.getByLabelText(/^ชื่อผู้ใช้/)).toHaveFocus();
    });

    test('the group follows the role and is not editable', async () => {
        routeApi();
        renderForm({ mode: 'create' });
        const group = await screen.findByRole('combobox', { name: 'กลุ่ม' });
        await waitFor(() => expect(group).toHaveTextContent('Learner'));
        expect(group).toBeDisabled();
    });

    test('POSTs the form, then opens the new user; a taken username lands on its field', async () => {
        const posts = [];
        let first = true;
        routeApi({
            'POST /api/users': (path, options) => {
                posts.push(options.body);
                if (first) {
                    first = false;
                    return fail(409, 'HTTP_409', 'Username already taken');
                }
                return ok({ success: true, user: { id: 501 } });
            },
        });
        renderForm({ mode: 'create' });
        await screen.findByRole('combobox', { name: 'กลุ่ม' });
        await userEvent.type(screen.getByLabelText(/^ชื่อผู้ใช้/), 'qa-4e-new');
        await userEvent.type(screen.getByLabelText(/^อีเมล/), 'qa-4e-new@example.test');
        await userEvent.type(screen.getByLabelText(/^ชื่อ-นามสกุล/), 'คิวเอ ใหม่');
        await userEvent.type(screen.getByLabelText(/^เบอร์โทรศัพท์/), '081-234-5678');
        await userEvent.type(screen.getByLabelText(/^รหัสผ่าน/), 'Passw0rd99');
        await userEvent.type(screen.getByLabelText(/^ยืนยันรหัสผ่าน/), 'Passw0rd99');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกผู้ใช้' }));
        expect(await screen.findByText('ชื่อผู้ใช้นี้มีคนใช้แล้ว')).toBeInTheDocument();
        expect(posts[0]).toEqual({
            username: 'qa-4e-new',
            email: 'qa-4e-new@example.test',
            fullName: 'คิวเอ ใหม่',
            phone: '0812345678',
            avatar: '',
            role: 'LEARNER',
            status: 'active',
            selectedGroups: ['LEARNER'],
            password: 'Passw0rd99',
        });
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกผู้ใช้' }));
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/manage-user/users/501'));
    });
});

describe('edit', () => {
    test('loads the user and PUTs every field, keeping the avatar', async () => {
        const puts = [];
        routeApi({ 'PUT /api/users': (path, options) => { puts.push([path, options.body]); return ok({ success: true }); } });
        renderForm({ mode: 'edit', userId: '7' });
        expect(await screen.findByRole('heading', { name: 'แก้ไขผู้ใช้ · สมชาย ใจดี' })).toBeInTheDocument();
        const phone = screen.getByLabelText(/^เบอร์โทรศัพท์/);
        await userEvent.clear(phone);
        await userEvent.type(phone, '0899999999');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0][0]).toBe('/api/users?id=7');
        expect(puts[0][1]).toMatchObject({ avatar: '/uploads/s.png', phone: '0899999999', role: 'LEARNER', status: 'active' });
        expect(puts[0][1]).not.toHaveProperty('password');
    });

    test('set a new password in a dialog (policy checked first)', async () => {
        const patches = [];
        routeApi({ 'PATCH /api/users': (path, options) => { patches.push([path, options.body]); return ok({ success: true }); } });
        renderForm({ mode: 'edit', userId: '7' });
        await userEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสผ่านใหม่' }));
        const dialog = await screen.findByRole('dialog', { name: 'ตั้งรหัสผ่านใหม่ให้ สมชาย ใจดี' });
        await userEvent.type(within(dialog).getByLabelText(/^รหัสผ่าน/), 'short');
        await userEvent.click(within(dialog).getByRole('button', { name: 'ตั้งรหัสผ่าน' }));
        expect(await within(dialog).findByText('รหัสผ่านต้องยาว 8–72 ตัวอักษร')).toBeInTheDocument();
        await userEvent.clear(within(dialog).getByLabelText(/^รหัสผ่าน/));
        await userEvent.type(within(dialog).getByLabelText(/^รหัสผ่าน/), 'NewPass123');
        await userEvent.type(within(dialog).getByLabelText(/^ยืนยันรหัสผ่าน/), 'NewPass123');
        await userEvent.click(within(dialog).getByRole('button', { name: 'ตั้งรหัสผ่าน' }));
        await waitFor(() => expect(patches).toEqual([['/api/users?id=7', { password: 'NewPass123' }]]));
        // the outer form was not submitted by the dialog's submit
        expect(apiFetch.mock.calls.filter(([, o]) => o?.method === 'PUT')).toHaveLength(0);
    });

    test('a closed account cannot be edited (the PUT would reopen it)', async () => {
        routeApi({}, [{ ...SOMCHAI, status: 'closed' }]);
        renderForm({ mode: 'edit', userId: '7' });
        expect(await screen.findByText('บัญชีนี้ปิดแล้ว เปิดบัญชีอีกครั้งก่อนแก้ไข')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'บันทึกการแก้ไข' })).not.toBeInTheDocument();
    });

    test('an unknown id says so', async () => {
        routeApi();
        renderForm({ mode: 'edit', userId: '999' });
        expect(await screen.findByText('ไม่พบผู้ใช้นี้')).toBeInTheDocument();
    });

    test('editing myself locks role and status (no self-demotion)', async () => {
        routeApi({}, [{ ...SOMCHAI, id: 36, role: 'admin', groups: ['ADMINISTRATOR'] }]);
        renderForm({ mode: 'edit', userId: '36' });
        expect(await screen.findByRole('combobox', { name: 'บทบาท' })).toBeDisabled();
        expect(screen.getByRole('combobox', { name: 'สถานะ' })).toBeDisabled();
    });
});
