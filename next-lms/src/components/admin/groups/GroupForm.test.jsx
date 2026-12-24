/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import { MODULES, MODULE_KEYS } from '@/lib/rbac/catalogue';
import GroupForm, { changedFields, dirtyText, validateGroupForm } from './GroupForm';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/group/edit/104',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const CATALOGUE = { levels: ['off', 'view', 'manage_own', 'manage_all'], modules: MODULE_KEYS.map((key) => ({ key, category: MODULES[key].category, levels: [...MODULES[key].levels], ownRule: MODULES[key].own })) };
const TEAM = { id: 104, code: 'COURSE-ASSISTANT', name: 'ผู้ช่วยจัดการคอร์ส', description: 'ดูแลการลงทะเบียน', roleCode: 'LEARNER', isActive: true, isSystemDefault: false, memberCount: 4 };

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x', data = null) => Promise.resolve({ ok: false, status, data, error: { status, code, message, field: null } });
const grants = (permissions, over = {}) => ({
    group: { id: 104, code: TEAM.code, name: TEAM.name, active: true, system: false, locked: false, wideImpact: false },
    version: 2,
    permissions: Object.fromEntries(MODULE_KEYS.map((key) => [key, permissions[key] || 'off'])),
    unknownGrants: {},
    memberCount: 4,
    carriesPermissions: Object.values(permissions).some((level) => level !== 'off'),
    ...over,
});

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/groups') return ok({ group: TEAM });
        if (key === 'GET /api/admin/rbac/modules') return ok(CATALOGUE);
        return fail(404, 'NOT_FOUND');
    });
}

const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);
const card = async (name) => screen.findByRole('region', { name });
const radios = (name) => within(screen.getByRole('radiogroup', { name })).getAllByRole('radio');

beforeEach(() => jest.clearAllMocks());

describe('helpers', () => {
    test('validation: code pattern; system groups skip the code', () => {
        const values = { name: 'ทีม', code: 'ทีม ใหม่', description: 'x', isActive: true };
        expect(validateGroupForm(values).code).toBe('รหัสกลุ่มใช้ได้เฉพาะ a–z 0–9 - _ ไม่เกิน 50 ตัว');
        expect(validateGroupForm(values, { system: true }).code).toBeUndefined();
        expect(validateGroupForm({ ...values, code: 'qa-rbac_1' })).toEqual({});
    });

    test('save bar text', () => {
        const initial = { name: 'a', code: 'x', description: 'd', isActive: true };
        expect(changedFields(initial, { ...initial, name: 'b', code: 'X' })).toEqual(['ชื่อกลุ่ม']);
        expect(dirtyText([], 1)).toBe('แก้ไขแล้ว 1 โมดูล');
        expect(dirtyText(['ชื่อกลุ่ม'], 0)).toBe('แก้ไขแล้ว: ชื่อกลุ่ม');
        expect(dirtyText(['ชื่อกลุ่ม'], 2)).toBe('แก้ไขแล้ว: ชื่อกลุ่ม · 2 โมดูล');
        expect(dirtyText([], 0)).toBe('');
    });
});

describe('permission matrix', () => {
    test('radio group per module: "—" for unsupported levels, arrow keys select, changed rows counted', async () => {
        routeApi({ 'GET /api/admin/groups/104/permissions': () => ok(grants({ courses: 'view' })) });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        await card('ผู้ใช้และกลุ่ม');
        // users: off, view, —, manage_all
        const users = radios('ผู้ใช้');
        expect(users.map((r) => r.textContent)).toEqual(['ปิด', 'ดู', 'จัดการทั้งหมด']);
        expect(users[0]).toHaveAttribute('aria-checked', 'true');
        expect(users[0]).toHaveAttribute('tabindex', '0');
        expect(users[1]).toHaveAttribute('tabindex', '-1');
        await userEvent.click(within(await card('รายงาน')).getByRole('button', { expanded: false }));
        // Read-only modules say "ดู…" (Figma: แดชบอร์ด).
        expect(radios('แดชบอร์ด').map((r) => r.textContent)).toEqual(['ปิด', 'ดูเฉพาะของตัวเอง', 'ดูทั้งหมด']);

        users[0].focus();
        await userEvent.keyboard('{ArrowRight}');
        expect(radios('ผู้ใช้')[1]).toHaveAttribute('aria-checked', 'true');
        expect(document.activeElement).toBe(radios('ผู้ใช้')[1]);
        await userEvent.keyboard('{ArrowRight}');
        expect(radios('ผู้ใช้')[2]).toHaveAttribute('aria-checked', 'true'); // skipped the unsupported column
        expect(screen.getByText('แก้ไขแล้ว 1 โมดูล')).toBeInTheDocument();
        await userEvent.keyboard('{ArrowRight}'); // wraps to ปิด = back to saved
        expect(screen.queryByText(/แก้ไขแล้ว/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    });

    test('category header is a tri-state checkbox (true / mixed / false)', async () => {
        routeApi({ 'GET /api/admin/groups/104/permissions': () => ok(grants({ courses: 'view' })) });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        const learning = await card('คอร์สและการเรียน');
        const tri = within(learning).getByRole('checkbox', { name: 'ตั้งสิทธิ์ทั้งหมวด คอร์สและการเรียน' });
        expect(tri).toHaveAttribute('aria-checked', 'mixed');
        await userEvent.click(tri);
        expect(tri).toHaveAttribute('aria-checked', 'true');
        expect(within(learning).getByText('6/6')).toBeInTheDocument();
        await userEvent.click(tri);
        expect(tri).toHaveAttribute('aria-checked', 'false');
        expect(within(learning).getByText('0/6')).toBeInTheDocument();
        // Fold button
        const fold = within(learning).getByRole('button', { expanded: true });
        await userEvent.click(fold);
        expect(fold).toHaveAttribute('aria-expanded', 'false');
    });

    test('unknown grants show in a read-only "อื่น ๆ" card and are sent back unchanged with the version', async () => {
        const puts = [];
        routeApi({
            'GET /api/admin/groups/104/permissions': () => ok(grants({}, { unknownGrants: { 'legacy.report_export': 'manage_all' } })),
            'PUT /api/admin/groups/104/permissions': (path, options) => {
                puts.push(options.body);
                return ok({ ...grants({ reports: 'manage_all' }), version: 3, changes: [], sessionsRevoked: false });
            },
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        const other = await card('อื่น ๆ');
        expect(within(other).getByText('legacy.report_export')).toBeInTheDocument();
        expect(within(other).getByText('อ่านอย่างเดียว')).toBeInTheDocument();
        expect(within(other).queryByRole('radio')).not.toBeInTheDocument();
        await userEvent.click(within(await card('รายงาน')).getByRole('button', { expanded: false }));
        await userEvent.click(radios('รายงาน')[2]);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0].version).toBe(2);
        expect(puts[0].permissions.reports).toBe('manage_all');
        expect(puts[0].permissions['legacy.report_export']).toBe('manage_all');
        expect(await screen.findByText('บันทึกกลุ่มแล้ว')).toBeInTheDocument();
    });
});

describe('save confirmations', () => {
    test('lowering asks first, with the members who will be signed out (R2.3)', async () => {
        const puts = [];
        routeApi({
            'GET /api/admin/groups/104/permissions': () => ok(grants({ enrolments: 'manage_all', certificates: 'manage_all' })),
            'PUT /api/admin/groups/104/permissions': (path, options) => {
                puts.push(options.body);
                return ok({ ...grants({ enrolments: 'view' }), version: 3, sessionsRevoked: true });
            },
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        await card('คอร์สและการเรียน');
        await userEvent.click(radios('การลงทะเบียน')[1]);
        await userEvent.click(radios('ใบประกาศ')[0]);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลดสิทธิ์ของกลุ่ม ผู้ช่วยจัดการคอร์ส' });
        expect(within(dialog).getByText('จัดการทั้งหมด → ดู')).toBeInTheDocument();
        expect(within(dialog).getByText('จัดการทั้งหมด → ปิด')).toBeInTheDocument();
        expect(within(dialog).getByText('ผู้ใช้ 4 คนจะต้องเข้าสู่ระบบใหม่ทันทีที่บันทึก')).toBeInTheDocument();
        expect(puts).toHaveLength(0);
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลดสิทธิ์ 2 โมดูล' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(await screen.findByText('บันทึกกลุ่มแล้ว ผู้ใช้ 4 คนต้องเข้าสู่ระบบใหม่')).toBeInTheDocument();
    });

    test('raising only does not ask', async () => {
        const puts = [];
        routeApi({
            'GET /api/admin/groups/104/permissions': () => ok(grants({})),
            'PUT /api/admin/groups/104/permissions': (path, options) => {
                puts.push(options.body);
                return ok({ ...grants({ courses: 'view' }), version: 3 });
            },
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        await userEvent.click(within(await card('คอร์สและการเรียน')).getByRole('button', { expanded: false }));
        await userEvent.click(radios('คอร์ส')[1]);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    test('a system group (wide impact) asks once, without a checkbox (R2.4)', async () => {
        const system = { ...TEAM, id: 102, code: 'INSTRUCTOR', name: 'ผู้สอน', roleCode: 'INSTRUCTOR', isSystemDefault: true };
        routeApi({
            'GET /api/groups': () => ok({ group: system }),
            'GET /api/admin/groups/102/permissions': () => ok(grants({}, { group: { id: 102, code: 'INSTRUCTOR', name: 'ผู้สอน', active: true, system: true, locked: false, wideImpact: true }, memberCount: 24 })),
            'PUT /api/admin/groups/102/permissions': () => ok({ ...grants({ reports: 'manage_all' }), version: 3 }),
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="102" />);
        await userEvent.click(within(await card('รายงาน')).getByRole('button', { expanded: false }));
        expect(screen.getByRole('textbox', { name: /รหัสกลุ่ม/ })).toBeDisabled();
        await userEvent.click(radios('รายงาน')[2]);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        const dialog = await screen.findByRole('dialog', { name: 'บันทึกสิทธิ์ของกลุ่มระบบ ผู้สอน' });
        expect(within(dialog).getByText('ปิด → ดูทั้งหมด')).toBeInTheDocument();
        expect(within(dialog).getByText('ผู้ใช้ที่สร้างเป็นผู้สอนจะเข้ากลุ่มนี้อัตโนมัติ')).toBeInTheDocument();
        expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'บันทึกให้ทั้งกลุ่ม' })).toBeEnabled();
    });
});

describe('stale version, locked, not admin, catalogue error', () => {
    test('409 STALE_VERSION: R2.7 notice, server state becomes the base, my edit stays, re-save uses the new version', async () => {
        const puts = [];
        routeApi({
            'GET /api/admin/groups/104/permissions': () => ok(grants({ courses: 'view' })),
            'PUT /api/admin/groups/104/permissions': (path, options) => {
                puts.push(options.body);
                if (puts.length === 1) {
                    const current = grants({ courses: 'manage_all', reports: 'manage_all' }).permissions;
                    return fail(409, 'STALE_VERSION', 'มีผู้อื่นแก้ไขสิทธิ์ของกลุ่มนี้แล้ว กรุณาโหลดล่าสุด', { error: { code: 'STALE_VERSION', message: 'x', version: 5, permissions: current } });
                }
                return ok({ ...grants({ courses: 'manage_all', reports: 'manage_all', questionnaires: 'manage_own' }), version: 6 });
            },
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        await card('คอร์สและการเรียน');
        await userEvent.click(radios('แบบสอบถาม')[2]);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        const notice = await screen.findByRole('alert');
        expect(notice).toHaveTextContent('มีผู้อื่นบันทึกกลุ่มนี้หลังคุณเปิดหน้า สิ่งที่คุณแก้ยังอยู่');
        expect(within(notice).getByRole('button', { name: 'โหลดล่าสุด' })).toBeInTheDocument();
        // Server's edit is now shown, mine is still there and still counted.
        expect(radios('คอร์ส')[3]).toHaveAttribute('aria-checked', 'true');
        expect(radios('แบบสอบถาม')[2]).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByText('แก้ไขแล้ว 1 โมดูล')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(puts).toHaveLength(2));
        expect(puts[1].version).toBe(5);
        expect(puts[1].permissions.courses).toBe('manage_all');
        expect(puts[1].permissions.questionnaires).toBe('manage_own');
    });

    test('ADMINISTRATOR: matrix locked at the highest level, lock badge, nothing to save', async () => {
        const admins = { ...TEAM, id: 101, code: 'ADMINISTRATOR', name: 'ผู้ดูแลระบบ', roleCode: 'ADMIN', isSystemDefault: true };
        routeApi({
            'GET /api/groups': () => ok({ group: admins }),
            'GET /api/admin/groups/101/permissions': () => ok(grants({}, { group: { id: 101, code: 'ADMINISTRATOR', name: 'ผู้ดูแลระบบ', active: true, system: true, locked: true, wideImpact: false } })),
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="101" />);
        await card('ผู้ใช้และกลุ่ม');
        expect(screen.getByText('ล็อก')).toBeInTheDocument();
        expect(screen.getByText('สิทธิ์มาจากบทบาทผู้ดูแลระบบ')).toBeInTheDocument();
        const users = radios('ผู้ใช้');
        expect(users[2]).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('radiogroup', { name: 'ผู้ใช้' })).toHaveAttribute('aria-readonly', 'true');
        await userEvent.click(users[0]);
        expect(radios('ผู้ใช้')[2]).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('checkbox', { name: 'ตั้งสิทธิ์ทั้งหมวด ผู้ใช้และกลุ่ม' })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    });

    test('not the main admin (403 ADMIN_ONLY): no matrix; add members shown disabled with its reason (R2.6)', async () => {
        routeApi({
            'GET /api/admin/rbac/modules': () => fail(403, 'ADMIN_ONLY', 'เฉพาะผู้ดูแลระบบหลักเท่านั้น'),
            'GET /api/admin/groups/104/permissions': () => fail(403, 'ADMIN_ONLY', 'เฉพาะผู้ดูแลระบบหลักเท่านั้น'),
        });
        wrap(<GroupForm user={{ ...ADMIN, role: 'instructor' }} mode="edit" groupId="104" />);
        const add = await screen.findByRole('button', { name: 'เพิ่มสมาชิก' });
        expect(add).toBeDisabled();
        expect(screen.getByText('แก้ได้เฉพาะผู้ดูแลระบบหลัก')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'สิทธิ์ของกลุ่ม' })).not.toBeInTheDocument();
        expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    });

    test('catalogue error (R2.2): retry box; group edits still save without touching permissions', async () => {
        const calls = [];
        let catalogueCalls = 0;
        routeApi({
            'GET /api/admin/rbac/modules': () => {
                catalogueCalls += 1;
                return fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง');
            },
            'GET /api/admin/groups/104/permissions': () => ok(grants({})),
            'PUT /api/groups': (path, options) => {
                calls.push(['group', path, options.body]);
                return ok({ success: true, group: { ...TEAM, name: 'ผู้ช่วยจัดการคอร์ส ภาคเหนือ' } });
            },
            'PUT /api/admin/groups/104/permissions': () => {
                calls.push(['perm']);
                return ok({});
            },
        });
        wrap(<GroupForm user={ADMIN} mode="edit" groupId="104" />);
        expect(await screen.findByText('โหลดรายการสิทธิ์ไม่สำเร็จ')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
        await waitFor(() => expect(catalogueCalls).toBe(2));
        const name = screen.getByRole('textbox', { name: /ชื่อกลุ่ม/ });
        await userEvent.type(name, ' ภาคเหนือ');
        expect(screen.getByText('แก้ไขแล้ว: ชื่อกลุ่ม')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(calls[0]).toEqual(['group', '/api/groups?id=104', { name: 'ผู้ช่วยจัดการคอร์ส ภาคเหนือ', description: 'ดูแลการลงทะเบียน', isActive: true, code: 'course-assistant' }]);
    });
});
