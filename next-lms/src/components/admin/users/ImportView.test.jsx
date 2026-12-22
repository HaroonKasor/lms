/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import ImportView from './ImportView';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/manage-user/import',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };

const PREVIEW = {
    importId: 'imp-123',
    fileName: 'qa-4e.csv',
    totals: { rows: 3, valid: 2, errors: 1, warnings: 1 },
    warnings: [{ code: 'UNKNOWN_COLUMN', message: 'ไม่รู้จักคอลัมน์ nickname จะไม่นำเข้าค่านี้' }],
    rows: [
        { line: 2, username: 'qa-4e-a', fullName: 'คิวเอ หนึ่ง', email: 'a@example.test', role: 'learner', group: '', status: 'READY', messages: [] },
        { line: 3, username: 'qa-4e-b', fullName: '=SUM(1)', email: 'b@example.test', role: 'learner', group: '', status: 'WARNING', messages: [{ code: 'FORMULA_INJECTION', message: 'ค่าขึ้นต้นด้วยสูตร จะบันทึกเป็นข้อความ' }] },
        { line: 4, username: 'qa-4e-c', fullName: 'คิวเอ สาม', email: 'c@example', role: 'learner', group: '', status: 'ERROR', messages: [{ code: 'INVALID_EMAIL', message: 'อีเมลไม่ถูกต้อง' }] },
    ],
};

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x', data = null) => Promise.resolve({ ok: false, status, data, error: { status, code, message, field: null } });

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        return fail(404, 'NOT_FOUND');
    });
}

const csv = (name = 'qa-4e.csv') => new File(['username,full_name,email\nqa-4e-a,คิวเอ,a@example.test\n'], name, { type: 'text/csv' });

function renderImport() {
    return render(
        <ToastProvider>
            <ImportView user={ADMIN} />
        </ToastProvider>,
    );
}

async function upload(file = csv()) {
    const input = document.querySelector('input[type="file"]');
    await userEvent.upload(input, file);
}

const currentStep = () => screen.getByRole('navigation', { name: 'ขั้นตอนการนำเข้า' }).querySelector('[aria-current="step"]')?.textContent || '';

beforeEach(() => {
    jest.clearAllMocks();
});

test('step 1: template link, column guide, and a non-CSV file is refused before upload', async () => {
    routeApi();
    renderImport();
    expect(screen.getByRole('link', { name: 'ดาวน์โหลดเทมเพลต' })).toHaveAttribute('href', '/api/admin/users/import/template');
    expect(screen.getByText('full_name')).toBeInTheDocument();
    expect(currentStep()).toContain('อัปโหลดไฟล์');
    const input = document.querySelector('input[type="file"]');
    await userEvent.upload(input, new File(['x'], 'users.xlsx', { type: 'application/vnd.ms-excel' }), { applyAccept: false });
    expect(await screen.findByText('ไฟล์ประเภทนี้ใช้ไม่ได้ เลือกไฟล์ CSV')).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
});

test('step 1 → 2: the file is POSTed as form data; a server refusal stays on step 1 with its message', async () => {
    routeApi({ 'POST /api/admin/users/import/preview': () => fail(400, 'MISSING_COLUMNS', 'ไฟล์ไม่มีคอลัมน์ email') });
    renderImport();
    await upload();
    expect(await screen.findByText('ไฟล์ไม่มีคอลัมน์ email')).toBeInTheDocument();
    const [, options] = apiFetch.mock.calls[0];
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('file').name).toBe('qa-4e.csv');
    expect(currentStep()).toContain('อัปโหลดไฟล์');
});

test('step 2: counts, file warning, error / warning rows with reasons, error filter, errors.csv link', async () => {
    routeApi({ 'POST /api/admin/users/import/preview': () => ok(PREVIEW) });
    renderImport();
    await upload();
    expect(await screen.findByText('qa-4e.csv')).toBeInTheDocument();
    expect(currentStep()).toContain('ตรวจสอบข้อมูล');
    expect(screen.getByText('พร้อมนำเข้า 2')).toBeInTheDocument();
    expect(screen.getAllByText('ผิดพลาด 1').length).toBeGreaterThan(0);
    expect(screen.getByText('ไม่รู้จักคอลัมน์ nickname จะไม่นำเข้าค่านี้')).toBeInTheDocument();
    expect(screen.getByText('อีเมลไม่ถูกต้อง')).toBeInTheDocument();
    expect(screen.getByText('ค่าขึ้นต้นด้วยสูตร จะบันทึกเป็นข้อความ')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ดาวน์โหลดแถวที่ผิดพลาด' })).toHaveAttribute('href', '/api/admin/users/import/imp-123/errors.csv');
    await userEvent.click(screen.getByRole('tab', { name: /ผิดพลาด/ }));
    expect(screen.queryByText('qa-4e-a')).not.toBeInTheDocument();
    expect(screen.getByText('qa-4e-c')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'นำเข้า 2 คน ข้าม 1 แถว' })).toBeEnabled();
});

test('step 2: nothing importable disables the import button', async () => {
    routeApi({ 'POST /api/admin/users/import/preview': () => ok({ ...PREVIEW, rows: [PREVIEW.rows[2]] }) });
    renderImport();
    await upload();
    expect(await screen.findByRole('button', { name: 'ไม่มีแถวที่นำเข้าได้' })).toBeDisabled();
});

test('step 3 → 4: confirm shows the invitation choice, sends only the import id + flag, then the summary', async () => {
    const confirms = [];
    routeApi({
        'POST /api/admin/users/import/preview': () => ok(PREVIEW),
        'POST /api/admin/users/import/[^/]+/confirm': (path, options) => {
            confirms.push([path, options.body]);
            return ok({ imported: 2, skipped: [{ line: 3, username: 'qa-4e-b', reason: 'ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว' }], invitationsSent: 0, invitationsFailed: 0 });
        },
    });
    renderImport();
    await upload();
    await userEvent.click(await screen.findByRole('button', { name: 'นำเข้า 2 คน ข้าม 1 แถว' }));
    const dialog = await screen.findByRole('dialog', { name: 'นำเข้าผู้ใช้ 2 คน' });
    expect(currentStep()).toContain('ยืนยัน');
    expect(within(dialog).getByText('ส่งลิงก์ตั้งรหัสผ่านทางอีเมล')).toBeInTheDocument();
    expect(within(dialog).getByText(/ผู้ใช้ทั้ง 2 คนจะได้รับอีเมลทันที/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('switch', { name: 'ส่งอีเมลตั้งรหัสผ่าน' }));
    expect(within(dialog).getByText('ไม่ส่งอีเมล ผู้ใช้กดลืมรหัสผ่านเองภายหลัง')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'นำเข้า 2 คน' }));
    await waitFor(() => expect(confirms).toEqual([['/api/admin/users/import/imp-123/confirm', { sendInvitations: false }]]));
    expect(await screen.findByRole('heading', { name: /นำเข้าผู้ใช้สำเร็จ 2 คน/ })).toBeInTheDocument();
    expect(currentStep()).toBe('');
    // skipped = the preview error row + the race-skipped row, each with its reason
    expect(screen.getByRole('heading', { name: 'แถวที่ข้าม 2 แถว' })).toBeInTheDocument();
    expect(screen.getByText('ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ไปที่รายการผู้ใช้' })).toHaveAttribute('href', '/admin-dashboard/manage-user/users');
});

test('a second confirm (ALREADY_IMPORTED) shows the stored summary instead of failing', async () => {
    routeApi({
        'POST /api/admin/users/import/preview': () => ok(PREVIEW),
        'POST /api/admin/users/import/[^/]+/confirm': () =>
            fail(409, 'ALREADY_IMPORTED', 'รายการนี้ถูกนำเข้าแล้ว', { error: {}, summary: { imported: 2, skipped: [], invitationsSent: 2, invitationsFailed: 0 } }),
    });
    renderImport();
    await upload();
    await userEvent.click(await screen.findByRole('button', { name: 'นำเข้า 2 คน ข้าม 1 แถว' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'นำเข้า 2 คน' }));
    expect(await screen.findByText('ไฟล์นี้นำเข้าไปแล้ว')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /นำเข้าผู้ใช้สำเร็จ 2 คน/ })).toBeInTheDocument();
});

test('an expired import goes back to step 1', async () => {
    routeApi({
        'POST /api/admin/users/import/preview': () => ok(PREVIEW),
        'POST /api/admin/users/import/[^/]+/confirm': () => fail(404, 'IMPORT_NOT_FOUND', 'ไม่พบรายการนำเข้าหรือหมดอายุแล้ว'),
    });
    renderImport();
    await upload();
    await userEvent.click(await screen.findByRole('button', { name: 'นำเข้า 2 คน ข้าม 1 แถว' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'นำเข้า 2 คน' }));
    expect(await screen.findByText('ผลตรวจหมดอายุแล้ว อัปโหลดไฟล์อีกครั้ง')).toBeInTheDocument();
    expect(currentStep()).toContain('อัปโหลดไฟล์');
});
