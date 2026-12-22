/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import UserListView from './UserListView';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/manage-user/users',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };

const person = (over = {}) => ({
    id: 1,
    username: 'somchai.j',
    email: 'somchai@example.test',
    fullName: 'สมชาย ใจดี',
    phone: '0812345678',
    avatar: '/uploads/somchai.png',
    role: 'learner',
    groups: ['LEARNER'],
    status: 'active',
    updatedAt: null,
    ...over,
});
const USERS = [
    person(),
    person({ id: 2, username: 'wipa.r', email: 'wipa@example.test', fullName: 'วิภา รักษ์งาน' }),
    person({ id: 3, username: 'preeya.s', email: 'preeya@example.test', fullName: 'ปรียา แสนดี', status: 'suspended' }),
    person({ id: 36, username: 'demo-admin', email: 'admin@example.test', fullName: 'ผู้ดูแล สาธิต', role: 'admin', groups: ['ADMINISTRATOR'] }),
    person({ id: 9, username: 'trashed.one', email: 'trashed@example.test', fullName: 'อยู่ ในถัง', status: 'suspended' }),
    person({ id: 10, username: 'purged-10', email: 'purged-10@invalid', fullName: 'purged-10', status: 'suspended' }),
];
const TRASH = [{ id: 9, name: 'อยู่ ในถัง', email: 'trashed@example.test', role: 'learner', deletedAt: '2026-11-10T00:00:00Z', daysLeft: 26, deletedBy: 36 }];
const GROUPS = [
    { id: 101, code: 'ADMINISTRATOR', name: 'Administrator', roleCode: 'ADMIN' },
    { id: 103, code: 'LEARNER', name: 'Learner', roleCode: 'LEARNER' },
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
        if (key === 'GET /api/admin/users/trash') return ok({ items: TRASH, page: 1, pageSize: 100, total: TRASH.length });
        if (key === 'GET /api/groups') return ok(GROUPS);
        return fail(404, 'NOT_FOUND');
    });
}

function renderList(params = {}) {
    return render(
        <ToastProvider>
            <UserListView user={ADMIN} params={params} />
        </ToastProvider>,
    );
}

const rowMenuButton = (name) => within(screen.getByRole('table')).getAllByRole('button', { name: new RegExp(name) }).find((b) => b.getAttribute('aria-haspopup'));

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard/manage-user/users');
});

describe('users list — the four states', () => {
    test('loading keeps the header and shows skeleton rows', async () => {
        let resolve;
        apiFetch.mockImplementation((path) => (path.startsWith('/api/users') ? new Promise((r) => { resolve = r; }) : path.startsWith('/api/groups') ? ok(GROUPS) : ok({ items: [], total: 0 })));
        renderList();
        const table = screen.getByRole('table', { name: 'รายการผู้ใช้' });
        expect(table).toHaveAttribute('aria-busy', 'true');
        expect(within(table).getByRole('columnheader', { name: /อีเมล/ })).toBeInTheDocument();
        await act(async () => resolve({ ok: true, status: 200, data: [] }));
    });

    test('ready: live users only — trashed and purged accounts are not listed', async () => {
        routeApi();
        renderList();
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(screen.getByText('4 คน')).toBeInTheDocument();
        expect(screen.queryByText('อยู่ ในถัง')).not.toBeInTheDocument();
        expect(screen.queryByText('purged-10')).not.toBeInTheDocument();
        expect(within(screen.getByRole('table')).getByText('ระงับ')).toBeInTheDocument();
    });

    test('empty: "ยังไม่มีผู้ใช้" with an add action', async () => {
        routeApi({ 'GET /api/users': () => ok([]), 'GET /api/admin/users/trash': () => ok({ items: [], total: 0 }) });
        renderList();
        expect(await screen.findByText('ยังไม่มีผู้ใช้')).toBeInTheDocument();
        expect(screen.getAllByRole('link', { name: 'เพิ่มผู้ใช้' }).some((a) => a.getAttribute('href') === '/admin-dashboard/manage-user/create')).toBe(true);
    });

    test('error: red box with the reason and a retry that reloads', async () => {
        let calls = 0;
        routeApi({ 'GET /api/users': () => { calls += 1; return calls === 1 ? fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง') : ok(USERS); } });
        renderList();
        expect(await screen.findByText('โหลดรายชื่อผู้ใช้ไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByText('ระบบขัดข้อง')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
    });

    test('filtered to nothing: "ไม่พบผู้ใช้ที่ตรงกับ …" and clear filters', async () => {
        routeApi();
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาผู้ใช้' }), 'ไม่มีใคร');
        expect(await screen.findByText('ไม่พบผู้ใช้ที่ตรงกับ “ไม่มีใคร”')).toBeInTheDocument();
        await userEvent.click(screen.getAllByRole('button', { name: 'ล้างตัวกรอง' }).at(-1));
        expect(await screen.findByText('สมชาย ใจดี')).toBeInTheDocument();
    });

    test('401 while loading opens the session-expired dialog (not the 403 wording)', async () => {
        routeApi({ 'GET /api/users': () => fail(401, 'UNAUTHORIZED', 'เข้าสู่ระบบก่อน') });
        renderList();
        expect(await screen.findByRole('dialog', { name: 'เซสชันหมดอายุ เข้าสู่ระบบอีกครั้ง' })).toBeInTheDocument();
        expect(screen.queryByText('403 · คุณไม่มีสิทธิ์เข้าหน้านี้')).not.toBeInTheDocument();
    });
});

describe('bulk suspend / activate', () => {
    test('both actions are always shown; activate is disabled when nobody selected is suspended', async () => {
        routeApi();
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: /สมชาย ใจดี/ }));
        expect(screen.getByRole('button', { name: 'ระงับผู้ใช้' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'เปิดใช้งาน' })).toBeDisabled();
    });

    test('suspend: confirm with names and count, skips self and already-suspended, PUTs the full record one by one', async () => {
        const puts = [];
        routeApi({ 'PUT /api/users': (path, options) => { puts.push([path, options.body]); return ok({ success: true }); } });
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
        await userEvent.click(screen.getByRole('button', { name: 'ระงับผู้ใช้' }));
        const dialog = await screen.findByRole('dialog', { name: 'ระงับผู้ใช้ 2 คน' });
        expect(within(dialog).getByText('2 คน ถูกระงับอยู่แล้ว')).toBeInTheDocument();
        expect(within(dialog).getByText('เปิดใช้งานผู้ใช้กลับได้ทุกเมื่อจากรายการผู้ใช้')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ระงับ 2 คน' }));
        await waitFor(() => expect(puts).toHaveLength(2));
        expect(puts.map(([path]) => path).sort()).toEqual(['/api/users?id=1', '/api/users?id=2']);
        expect(puts.find(([path]) => path.endsWith('=1'))[1]).toEqual({
            username: 'somchai.j',
            email: 'somchai@example.test',
            fullName: 'สมชาย ใจดี',
            phone: '0812345678',
            avatar: '/uploads/somchai.png',
            status: 'suspended',
            role: 'LEARNER',
            selectedGroups: ['LEARNER'],
        });
        expect(await screen.findByText('ระงับผู้ใช้ 2 คนแล้ว')).toBeInTheDocument();
    });

    test('a refused row is reported with the server reason', async () => {
        routeApi({ 'PUT /api/users': (path) => (path.endsWith('=2') ? fail(403, 'HTTP_403', 'บัญชีผู้สอนเดโมถูกล็อก ไม่สามารถแก้ไขได้') : ok({ success: true })) });
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(screen.getByRole('checkbox', { name: /สมชาย ใจดี/ }));
        await userEvent.click(screen.getByRole('checkbox', { name: /วิภา รักษ์งาน/ }));
        await userEvent.click(screen.getByRole('button', { name: 'ระงับผู้ใช้' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ระงับ 2 คน' }));
        expect(await screen.findByText('ระงับผู้ใช้ 1 คนแล้ว')).toBeInTheDocument();
        expect(screen.getByText('ทำไม่สำเร็จ 1 คน: บัญชีผู้สอนเดโมถูกล็อก ไม่สามารถแก้ไขได้')).toBeInTheDocument();
    });

    test('my own row has no suspend / delete in its menu', async () => {
        routeApi();
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(rowMenuButton('ผู้ดูแล สาธิต'));
        expect(await screen.findByRole('menuitem', { name: 'ดูรายละเอียด' })).toBeInTheDocument();
        expect(screen.queryByRole('menuitem', { name: 'ระงับผู้ใช้' })).not.toBeInTheDocument();
        expect(screen.queryByRole('menuitem', { name: 'ลบ' })).not.toBeInTheDocument();
    });
});

describe('delete → trash → restore / purge', () => {
    test('ลบ moves the user to the 30-day trash', async () => {
        const deletes = [];
        routeApi({ 'DELETE /api/admin/users/\\d+': (path) => { deletes.push(path); return ok({ ok: true }); } });
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(rowMenuButton('สมชาย ใจดี'));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบ สมชาย ใจดี' });
        expect(within(dialog).getByText('30 วัน แล้วลบข้อมูลส่วนตัวถาวร')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ย้ายไปถังขยะ' }));
        await waitFor(() => expect(deletes).toEqual(['/api/admin/users/1']));
        expect(await screen.findByText('ย้ายไปถังขยะแล้ว')).toBeInTheDocument();
    });

    test('the demo-protection refusal is shown in Thai', async () => {
        routeApi({ 'DELETE /api/admin/users/\\d+': () => fail(400, 'DEMO_PROTECTED', 'Demo account is protected.') });
        renderList();
        await screen.findByText('สมชาย ใจดี');
        await userEvent.click(rowMenuButton('สมชาย ใจดี'));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบ' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ย้ายไปถังขยะ' }));
        expect(await screen.findByText('บัญชีสาธิตนี้ถูกป้องกันไว้')).toBeInTheDocument();
    });

    test('trash view: days left, restore', async () => {
        const posts = [];
        routeApi({ 'POST /api/admin/users/\\d+/restore': (path) => { posts.push(path); return ok({ ok: true }); } });
        renderList({ status: 'trash' });
        const table = await screen.findByRole('table', { name: 'ผู้ใช้ในถังขยะ' });
        expect(await within(table).findByText('อยู่ ในถัง')).toBeInTheDocument();
        expect(within(table).getByText('26 วัน')).toBeInTheDocument();
        await userEvent.click(rowMenuButton('อยู่ ในถัง'));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'กู้คืน' }));
        await userEvent.click(within(await screen.findByRole('dialog', { name: 'กู้คืน อยู่ ในถัง' })).getByRole('button', { name: 'กู้คืน' }));
        await waitFor(() => expect(posts).toEqual(['/api/admin/users/9/restore']));
        expect(await screen.findByText('กู้คืนผู้ใช้แล้ว')).toBeInTheDocument();
    });

    test('purge now needs the e-mail typed exactly, then POSTs it as confirmText', async () => {
        const bodies = [];
        routeApi({ 'POST /api/admin/users/\\d+/purge-now': (path, options) => { bodies.push([path, options.body]); return ok({ ok: true, purged: true }); } });
        renderList({ status: 'trash' });
        await screen.findByText('อยู่ ในถัง');
        await userEvent.click(rowMenuButton('อยู่ ในถัง'));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบถาวรทันที' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบ อยู่ ในถัง ถาวร' });
        const confirm = within(dialog).getByRole('button', { name: 'ลบถาวร' });
        expect(confirm).toBeDisabled();
        const input = within(dialog).getByRole('textbox');
        await userEvent.type(input, 'trashed@example.tes');
        expect(confirm).toBeDisabled();
        await userEvent.type(input, 't');
        expect(confirm).toBeEnabled();
        await userEvent.click(confirm);
        await waitFor(() => expect(bodies).toEqual([['/api/admin/users/9/purge-now', { confirmText: 'trashed@example.test' }]]));
        expect(await screen.findByText('ลบผู้ใช้ถาวรแล้ว')).toBeInTheDocument();
    });

    test('a closed account offers "เปิดบัญชีอีกครั้ง" and POSTs reopen', async () => {
        const posts = [];
        routeApi({
            'GET /api/users': () => ok([person({ id: 5, fullName: 'ปิด แล้ว', status: 'closed' })]),
            'POST /api/admin/users/\\d+/reopen': (path) => { posts.push(path); return ok({ ok: true }); },
        });
        renderList();
        await screen.findByText('ปิด แล้ว');
        await userEvent.click(rowMenuButton('ปิด แล้ว'));
        expect(screen.queryByRole('menuitem', { name: 'แก้ไข' })).not.toBeInTheDocument();
        await userEvent.click(await screen.findByRole('menuitem', { name: 'เปิดบัญชีอีกครั้ง' }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'เปิดบัญชี' }));
        await waitFor(() => expect(posts).toEqual(['/api/admin/users/5/reopen']));
    });
});
