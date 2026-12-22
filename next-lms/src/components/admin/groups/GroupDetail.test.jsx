/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import GroupDetail from './GroupDetail';
import GroupListView from './GroupListView';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/group',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const GROUPS = [
    { id: 101, code: 'ADMINISTRATOR', name: 'Administrator', description: 'ผู้ดูแล', roleCode: 'ADMIN', isSystemDefault: true, lastUpdatedAt: null },
    { id: 102, code: 'INSTRUCTOR', name: 'Instructor', description: 'ผู้สอน', roleCode: 'INSTRUCTOR', isSystemDefault: true, lastUpdatedAt: null },
    { id: 103, code: 'LEARNER', name: 'Learner', description: 'ผู้เรียน', roleCode: 'LEARNER', isSystemDefault: true, lastUpdatedAt: null },
];
const person = (over) => ({ phone: '', avatar: '', status: 'active', updatedAt: null, role: 'learner', groups: ['LEARNER'], ...over });
const USERS = [
    person({ id: 1, username: 'somchai.j', email: 's@example.test', fullName: 'สมชาย ใจดี' }),
    person({ id: 2, username: 'wipa.r', email: 'w@example.test', fullName: 'วิภา รักษ์งาน' }),
    person({ id: 3, username: 'teacher.t', email: 't@example.test', fullName: 'ครู สอนดี', role: 'instructor', groups: ['INSTRUCTOR'] }),
    person({ id: 4, username: 'closed.c', email: 'c@example.test', fullName: 'ปิด บัญชี', status: 'closed' , groups: ['INSTRUCTOR'], role: 'instructor' }),
    person({ id: 36, username: 'demo-admin', email: 'a@example.test', fullName: 'ผู้ดูแล สาธิต', role: 'admin', groups: ['ADMINISTRATOR'] }),
    person({ id: 9, username: 'in.trash', email: 'x@example.test', fullName: 'ใน ถังขยะ' }),
];

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/users') return ok(USERS);
        if (key === 'GET /api/admin/users/trash') return ok({ items: [{ id: 9 }], total: 1 });
        if (key === 'GET /api/groups') return ok(GROUPS);
        return fail(404, 'NOT_FOUND');
    });
}

const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => jest.clearAllMocks());

describe('group list', () => {
    const perms = (permissions, group = {}) => ok({ group: { system: false, locked: false, ...group }, version: 1, permissions, unknownGrants: {}, memberCount: 0, carriesPermissions: true });

    test('member counts come from live users (trash excluded); create link; system badge; permission badges', async () => {
        routeApi({
            'GET /api/admin/groups/101/permissions': () => perms({}, { system: true, locked: true }),
            'GET /api/admin/groups/102/permissions': () => perms({ courses: 'view', reports: 'manage_all' }, { system: true }),
            'GET /api/admin/groups/103/permissions': () => perms({ courses: 'off' }, { system: true }),
        });
        wrap(<GroupListView user={ADMIN} />);
        const table = await screen.findByRole('table', { name: 'รายการกลุ่ม' });
        const learnerRow = (await within(table).findByText('Learner')).closest('tr');
        expect(within(learnerRow).getByText('2')).toBeInTheDocument();
        expect(screen.getAllByRole('link', { name: /สร้างกลุ่ม/ })[0]).toHaveAttribute('href', '/admin-dashboard/group/create');
        const adminRow = within(table).getByText('Administrator').closest('tr');
        expect(await within(adminRow).findByText('ทุกโมดูล')).toBeInTheDocument();
        const instructorRow = within(table).getByText('Instructor').closest('tr');
        expect(await within(instructorRow).findByText('มีสิทธิ์ 2')).toBeInTheDocument();
        expect(within(learnerRow).getAllByText('—').length).toBeGreaterThan(0);
        expect(within(learnerRow).getByText('ระบบ')).toBeInTheDocument();
    });

    test('row menu: edit goes to the full page; delete is shown but disabled with its reason', async () => {
        routeApi({ 'GET /api/admin/groups/[0-9]+/permissions': () => perms({}) });
        wrap(<GroupListView user={ADMIN} />);
        const table = await screen.findByRole('table', { name: 'รายการกลุ่ม' });
        await within(table).findByText('Learner');
        await userEvent.click(within(table).getAllByRole('button', { name: /Learner/ }).find((b) => b.getAttribute('aria-haspopup')));
        const del = await screen.findByRole('menuitem', { name: /ลบกลุ่ม/ });
        expect(del).toHaveAttribute('aria-disabled', 'true');
        expect(del).toHaveTextContent('กลุ่มระบบลบไม่ได้');
        await userEvent.click(screen.getByRole('menuitem', { name: 'แก้ไขกลุ่มและสิทธิ์' }));
        expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/group/edit/103');
    });

    test('delete refused by the server (members added meanwhile) shows the blocked dialog with a members link', async () => {
        const custom = { id: 104, code: 'QA-TEAM', name: 'QA team', description: 'ทีม', roleCode: 'LEARNER', isActive: true, isSystemDefault: false, lastUpdatedAt: null };
        routeApi({
            'GET /api/groups': () => ok([...GROUPS, custom]),
            'GET /api/admin/groups/[0-9]+/permissions': () => perms({ reports: 'view' }),
            'DELETE /api/groups': () => fail(409, 'GROUP_HAS_MEMBERS', 'ไม่สามารถลบกลุ่มที่ยังมีสมาชิกได้'),
        });
        wrap(<GroupListView user={ADMIN} />);
        const table = await screen.findByRole('table', { name: 'รายการกลุ่ม' });
        await within(table).findByText('QA team');
        await userEvent.click(within(table).getAllByRole('button', { name: /QA team/ }).find((b) => b.getAttribute('aria-haspopup')));
        await userEvent.click(await screen.findByRole('menuitem', { name: /ลบกลุ่ม/ }));
        const confirm = await screen.findByRole('dialog', { name: 'ลบกลุ่ม QA team' });
        await userEvent.click(within(confirm).getByRole('button', { name: 'ลบกลุ่ม' }));
        const blocked = await screen.findByRole('dialog', { name: 'ลบกลุ่ม QA team ไม่ได้' });
        expect(within(blocked).getByText('ลบได้เฉพาะกลุ่มที่ไม่มีสมาชิก นำสมาชิกออกให้หมดก่อนแล้วลบอีกครั้ง')).toBeInTheDocument();
        await userEvent.click(within(blocked).getByRole('button', { name: 'ดูสมาชิก' }));
        expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/group/104');
    });

    test('not the main admin: the permissions API answers 403 and the column and filter are left out', async () => {
        routeApi({ 'GET /api/admin/groups/[0-9]+/permissions': () => fail(403, 'ADMIN_ONLY', 'เฉพาะผู้ดูแลระบบหลักเท่านั้น') });
        wrap(<GroupListView user={ADMIN} />);
        const table = await screen.findByRole('table', { name: 'รายการกลุ่ม' });
        await within(table).findByText('Learner');
        await waitFor(() => expect(within(table).queryByRole('columnheader', { name: 'สิทธิ์' })).not.toBeInTheDocument());
        expect(screen.queryByRole('combobox', { name: /สิทธิ์/ })).not.toBeInTheDocument();
    });
});

describe('group members', () => {
    test('lists members only; empty search result is its own state', async () => {
        routeApi();
        wrap(<GroupDetail user={ADMIN} groupId="103" />);
        const table = await screen.findByRole('table', { name: 'สมาชิกในกลุ่ม' });
        expect(await within(table).findByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(within(table).queryByText('ครู สอนดี')).not.toBeInTheDocument();
        expect(within(table).queryByText('ใน ถังขยะ')).not.toBeInTheDocument();
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาสมาชิกในกลุ่ม' }), 'zzz');
        expect(await screen.findByText('ไม่พบสมาชิกที่ตรงกับ “zzz”')).toBeInTheDocument();
    });

    test('add members: picker hides members, closed accounts and me; warns about the role change; PUTs one by one', async () => {
        const puts = [];
        routeApi({ 'PUT /api/users': (path, options) => { puts.push([path, options.body]); return ok({ success: true }); } });
        wrap(<GroupDetail user={ADMIN} groupId="102" />);
        await screen.findByRole('table', { name: 'สมาชิกในกลุ่ม' });
        await userEvent.click(screen.getAllByRole('button', { name: 'เพิ่มสมาชิก' })[0]);
        const dialog = await screen.findByRole('dialog', { name: 'เพิ่มสมาชิกเข้า Instructor' });
        const picker = within(dialog).getByRole('list', { name: 'ผู้ใช้ที่เพิ่มได้' });
        expect(within(picker).getByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(within(picker).queryByText('ครู สอนดี')).not.toBeInTheDocument();
        expect(within(picker).queryByText('ปิด บัญชี')).not.toBeInTheDocument();
        expect(within(picker).queryByText('ผู้ดูแล สาธิต')).not.toBeInTheDocument();
        const add = within(dialog).getByRole('button', { name: 'เพิ่ม 0 คน' });
        expect(add).toBeDisabled();
        await userEvent.click(within(picker).getByRole('checkbox', { name: 'สมชาย ใจดี' }));
        await userEvent.click(within(picker).getByRole('checkbox', { name: 'วิภา รักษ์งาน' }));
        expect(within(dialog).getByText('บทบาทของผู้ใช้ที่เลือกจะเปลี่ยนเป็น “ผู้สอน” และออกจากกลุ่มเดิม')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'เพิ่ม 2 คน' }));
        await waitFor(() => expect(puts).toHaveLength(2));
        expect(puts[0][1]).toMatchObject({ role: 'INSTRUCTOR', selectedGroups: ['INSTRUCTOR'], status: 'active' });
        expect(await screen.findByText('เพิ่มสมาชิก 2 คนแล้ว')).toBeInTheDocument();
    });

    test('move selected members to another group', async () => {
        const puts = [];
        routeApi({ 'PUT /api/users': (path, options) => { puts.push([path, options.body]); return ok({ success: true }); } });
        wrap(<GroupDetail user={ADMIN} groupId="103" />);
        const table = await screen.findByRole('table', { name: 'สมาชิกในกลุ่ม' });
        await within(table).findByText('สมชาย ใจดี');
        await userEvent.click(within(table).getByRole('checkbox', { name: /สมชาย ใจดี/ }));
        await userEvent.click(screen.getByRole('button', { name: 'ย้ายไปกลุ่มอื่น' }));
        const dialog = await screen.findByRole('dialog', { name: 'ย้ายสมาชิก 1 คนไปกลุ่มอื่น' });
        expect(within(dialog).getByRole('combobox', { name: /ย้ายไปกลุ่ม/ })).toHaveTextContent('Administrator');
        await userEvent.click(within(dialog).getByRole('combobox', { name: /ย้ายไปกลุ่ม/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'Instructor' }));
        await userEvent.click(within(dialog).getByRole('button', { name: 'ย้าย 1 คน' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0]).toEqual(['/api/users?id=1', expect.objectContaining({ role: 'INSTRUCTOR', selectedGroups: ['INSTRUCTOR'] })]);
    });

    test('unknown group id', async () => {
        routeApi();
        wrap(<GroupDetail user={ADMIN} groupId="999" />);
        expect(await screen.findByText('ไม่พบกลุ่มนี้')).toBeInTheDocument();
    });
});
