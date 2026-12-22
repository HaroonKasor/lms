/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import CategoriesAdmin from './CategoriesAdmin';
import { createPayload, filterCategories, newCategoryCode, supportsOrder, updatePayload, validateCategory } from './model';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/category',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์ สาธิต', role: 'instructor' };
const CATS = [
    { id: 22, name: 'ทักษะสำนักงาน', code: 'DEMO-OFFICE', slug: 'demo-office', isActive: true, parentId: null, detail: 'รายละเอียด', categoryDetail: 'รายละเอียด' },
    { id: 25, name: 'การขายและการตลาด', code: 'CAT-1', slug: 'category-1', isActive: false, parentId: null, detail: '', categoryDetail: '' },
];
const COURSES = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, categoryId: 22 }));

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, message, code = `HTTP_${status}`) => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

let calls;
function routeApi(handlers = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/categories') return ok(CATS);
        if (key === 'GET /api/admin/courses') return ok({ courses: COURSES });
        return fail(404, 'Not found');
    });
}
const sent = (prefix) => calls.filter((c) => c.key.startsWith(prefix));
const renderPage = (user = ADMIN) => render(<ToastProvider><CategoriesAdmin user={user} /></ToastProvider>);
const openMenu = async (name) => userEvent.click(screen.getAllByRole('button', { name: new RegExp(name) }).find((b) => b.getAttribute('aria-haspopup')));

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard/learn/category');
});

describe('category model', () => {
    test('validation, payloads and order detection', () => {
        expect(validateCategory({ name: '  ' })).toEqual({ name: 'required' });
        expect(validateCategory({ name: 'x'.repeat(256) })).toEqual({ name: 'long' });
        expect(newCategoryCode(1_700_000_000_000, () => 0)).toMatch(/^CAT-[0-9A-Z]+00$/);
        expect(createPayload({ name: ' ใหม่ ', isActive: true }, { code: 'CAT-X' })).toEqual({ name: 'ใหม่', isActive: true, code: 'CAT-X' });
        // PUT replaces every field, so the stored code / slug / detail / parent go back unchanged.
        expect(updatePayload(CATS[0], { isActive: false })).toEqual({ name: 'ทักษะสำนักงาน', code: 'DEMO-OFFICE', slug: 'demo-office', isActive: false, categoryDetail: 'รายละเอียด', mainCategory: '' });
        expect(supportsOrder(CATS)).toBe(false);
        expect(supportsOrder([{ ...CATS[0], sortOrder: 2 }])).toBe(true);
        expect(filterCategories([{ name: 'ข', sortOrder: 2 }, { name: 'ก', sortOrder: 1 }], { q: '', status: '' }).map((c) => c.name)).toEqual(['ก', 'ข']);
    });
});

describe('category page', () => {
    test('rows with course counts and the toggle', async () => {
        routeApi();
        renderPage();
        expect(await screen.findByText('ทักษะสำนักงาน')).toBeInTheDocument();
        expect(screen.getByText('8 คอร์ส')).toBeInTheDocument();
        expect(screen.getByText(/จาก 2 /)).toBeInTheDocument(); // the total sits in the footer with the pager
        expect(screen.getByRole('switch', { name: 'เปิดใช้งาน การขายและการตลาด' })).toHaveAttribute('aria-checked', 'false');
        // No display order in the API yet → no ลำดับ column.
        expect(screen.queryByRole('columnheader', { name: 'ลำดับ' })).not.toBeInTheDocument();
    });

    test('delete is blocked when courses use the category; no DELETE is sent', async () => {
        routeApi();
        renderPage();
        await screen.findByText('ทักษะสำนักงาน');
        await openMenu('ทักษะสำนักงาน');
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบหมวดหมู่' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบหมวดหมู่นี้ไม่ได้' });
        expect(within(dialog).getByText('ย้ายคอร์สทั้ง 8 รายการไปหมวดอื่นก่อน จึงจะลบหมวดนี้ได้')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ดูคอร์สในหมวดนี้' }));
        expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/learn/course?category=22');
        expect(sent('DELETE')).toHaveLength(0);
    });

    test('the backend refusal (400 "in use") also lands in the blocked dialog', async () => {
        routeApi({ 'DELETE /api/categories\\?id=25': () => fail(400, 'Cannot delete category in use by courses') });
        renderPage(INSTRUCTOR);
        await screen.findByText('การขายและการตลาด');
        expect(screen.getAllByText('—').length).toBeGreaterThan(0);
        await openMenu('การขายและการตลาด');
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบหมวดหมู่' }));
        const confirm = await screen.findByRole('dialog', { name: 'ลบหมวดหมู่นี้' });
        await userEvent.click(within(confirm).getByRole('button', { name: 'ลบหมวดหมู่' }));
        expect(await screen.findByRole('dialog', { name: 'ลบหมวดหมู่นี้ไม่ได้' })).toBeInTheDocument();
        expect(screen.getByText('ย้ายคอร์สในหมวดนี้ไปหมวดอื่นก่อน จึงจะลบหมวดนี้ได้')).toBeInTheDocument();
    });

    test('an unused category is deleted after the confirm', async () => {
        routeApi({ 'DELETE /api/categories\\?id=25': () => ok({ success: true }) });
        renderPage();
        await screen.findByText('การขายและการตลาด');
        await openMenu('การขายและการตลาด');
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบหมวดหมู่' }));
        const confirm = await screen.findByRole('dialog', { name: 'ลบหมวดหมู่นี้' });
        expect(within(confirm).getByText('ไม่มี')).toBeInTheDocument();
        await userEvent.click(within(confirm).getByRole('button', { name: 'ลบหมวดหมู่' }));
        expect(await screen.findByText('ลบหมวดหมู่แล้ว')).toBeInTheDocument();
    });

    test('toggle sends the whole row back and reverts on failure', async () => {
        routeApi({ 'PUT /api/categories\\?id=22': () => fail(500, 'ระบบขัดข้อง ลองใหม่อีกครั้ง', 'INTERNAL_ERROR') });
        renderPage();
        await screen.findByText('ทักษะสำนักงาน');
        const toggle = screen.getByRole('switch', { name: 'เปิดใช้งาน ทักษะสำนักงาน' });
        await userEvent.click(toggle);
        await waitFor(() => expect(sent('PUT')).toHaveLength(1));
        expect(sent('PUT')[0].body).toMatchObject({ code: 'DEMO-OFFICE', slug: 'demo-office', categoryDetail: 'รายละเอียด', isActive: false });
        await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
        expect(await screen.findByText('ระบบขัดข้อง ลองใหม่อีกครั้ง')).toBeInTheDocument();
    });

    test('add dialog: name is required; a duplicate (409) is shown on the field', async () => {
        routeApi({ 'POST /api/categories': () => fail(409, 'Category name already exists') });
        renderPage();
        await screen.findByText('ทักษะสำนักงาน');
        await userEvent.click(screen.getByRole('button', { name: 'เพิ่มหมวดหมู่' }));
        const dialog = await screen.findByRole('dialog', { name: 'เพิ่มหมวดหมู่' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'บันทึกหมวดหมู่' }));
        expect(within(dialog).getByText('กรอกชื่อหมวดหมู่')).toBeInTheDocument();
        expect(sent('POST')).toHaveLength(0);
        await userEvent.type(within(dialog).getByLabelText(/ชื่อหมวดหมู่/), 'ทักษะสำนักงาน');
        await userEvent.click(within(dialog).getByRole('button', { name: 'บันทึกหมวดหมู่' }));
        expect(await within(dialog).findByText('ชื่อหรือรหัสหมวดหมู่นี้ซ้ำกับที่มีอยู่')).toBeInTheDocument();
        expect(sent('POST')[0].body).toMatchObject({ name: 'ทักษะสำนักงาน', isActive: true, code: expect.stringMatching(/^CAT-/) });
    });

    test('empty and error states', async () => {
        routeApi({ 'GET /api/categories': () => ok([]) });
        const { unmount } = renderPage();
        expect(await screen.findByText('ยังไม่มีหมวดหมู่คอร์ส')).toBeInTheDocument();
        unmount();
        routeApi({ 'GET /api/categories': () => fail(500, 'ระบบขัดข้อง ลองใหม่อีกครั้ง', 'INTERNAL_ERROR') });
        renderPage();
        expect(await screen.findByText('โหลดหมวดหมู่ไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
    });
});

describe('order and coded errors', () => {
    const ORDERED = [
        { ...CATS[0], sortOrder: 1 },
        { ...CATS[1], sortOrder: 2 },
    ];

    test('arrows save the new order through /api/categories/reorder', async () => {
        routeApi({
            'GET /api/categories': () => ok(ORDERED),
            'PUT /api/categories/reorder': () => ok({ success: true, order: [25, 22] }),
        });
        renderPage();
        await screen.findByText('ทักษะสำนักงาน');
        expect(screen.getByRole('button', { name: 'เลื่อน ทักษะสำนักงาน ขึ้น' })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: 'เลื่อน ทักษะสำนักงาน ลง' }));
        await waitFor(() => expect(sent('PUT /api/categories/reorder')).toHaveLength(1));
        expect(sent('PUT /api/categories/reorder')[0].body).toEqual({ ids: [25, 22] });
        expect(await screen.findByText('บันทึกลำดับแล้ว')).toBeInTheDocument();
    });

    test('a coded API error reads in Thai, never the English message', async () => {
        routeApi({
            'GET /api/categories': () => ok(ORDERED),
            'PUT /api/categories\\?id=22': () => Promise.resolve({ ok: false, status: 400, data: null, error: { status: 400, code: 'INVALID_CODE', message: 'Bad code', field: 'code' } }),
        });
        renderPage();
        await screen.findByText('ทักษะสำนักงาน');
        await userEvent.click(screen.getByRole('switch', { name: /ทักษะสำนักงาน/ }));
        expect(await screen.findByText('รหัสหมวดหมู่ใช้ได้เฉพาะ A–Z 0–9 - _ ไม่เกิน 50 ตัว')).toBeInTheDocument();
        expect(screen.queryByText('Bad code')).not.toBeInTheDocument();
    });
});
