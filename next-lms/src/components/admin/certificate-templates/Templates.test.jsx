/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import { fieldsFrom, positionsFrom, requestBody, templateError, validateTemplate, valuesFrom } from './model';
import { previewMessage } from './PreviewDialog';
import TemplateEditor from './TemplateEditor';
import TemplateList from './TemplateList';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/certificate-template',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const FIELDS = {
    recipient: { x: 0.5, y: 0.5, size: 0.045 },
    course: { x: 0.5, y: 0.65 },
    date: { x: 0.3, y: 0.82 },
    hours: { x: 0.5, y: 0.78 },
    certificateNumber: { x: 0.08, y: 0.94 },
    qr: { x: 0.89, y: 0.83, width: 0.1 },
    signature: { x: 0.78, y: 0.84, width: 0.18 },
    signerName: { x: 0.78, y: 0.91 },
    signerTitle: { x: 0.78, y: 0.935 },
};
const DEFAULT = { id: 1, name: 'GoSkillUp default certificate', backgroundUrl: '/images/certificate-template-achievement.png', signatureUrl: null, signerName: 'GoSkillUp', signerTitle: 'L&D', fields: FIELDS, isDefault: true, updatedAt: '2026-11-13T15:04:15.000Z' };
const OTHER = { ...DEFAULT, id: 2, name: 'QA 4f แม่แบบ', isDefault: false, backgroundUrl: 'private:certificate-templates/0b3f2c3e-1111-4222-8333-444455556666.png' };

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x', field = null) => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field } });

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        if (key === 'GET /api/admin/certificate-templates') return ok({ items: [DEFAULT, OTHER] });
        if (key === 'GET /api/admin/certificate-templates/2') return ok({ template: OTHER });
        return fail(404, 'NOT_FOUND');
    });
}
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    global.URL.createObjectURL = jest.fn(() => 'blob:preview');
    global.URL.revokeObjectURL = jest.fn();
});

describe('model', () => {
    test('positions round-trip 0–1 ⇄ % (size only when set)', () => {
        const p = positionsFrom(FIELDS);
        expect(p.recipient).toEqual({ x: '50', y: '50', size: '4.5' });
        expect(p.course.size).toBe('');
        expect(p.qr.size).toBe('10');
        const back = fieldsFrom(p);
        expect(back.recipient).toEqual({ x: 0.5, y: 0.5, size: 0.045 });
        expect(back.course).toEqual({ x: 0.5, y: 0.65 });
        expect(back.qr).toEqual({ x: 0.89, y: 0.83, width: 0.1 });
    });

    test('validation: name 1–120, signer ≤ 120, every position 0–100 with up to 2 decimals', () => {
        const values = valuesFrom(DEFAULT);
        expect(validateTemplate(values)).toEqual({});
        const bad = { ...values, name: ' ', signerName: 'x'.repeat(121), positions: { ...values.positions, qr: { x: '101', y: '-1', size: 'abc' } } };
        const errors = validateTemplate(bad);
        expect(Object.keys(errors).sort()).toEqual(['name', 'qr.size', 'qr.x', 'qr.y', 'signerName']);
        expect(errors['qr.x']).toBe('ใส่ตัวเลข 0–100');
    });

    test('requestBody: JSON without images, multipart with them', () => {
        const values = valuesFrom(DEFAULT);
        const json = requestBody(values);
        expect(json).toMatchObject({ name: 'GoSkillUp default certificate', isDefault: true });
        expect(json).not.toHaveProperty('backgroundUrl');
        const file = new File(['x'], 'bg.png', { type: 'image/png' });
        const form = requestBody(values, { background: file });
        expect(form).toBeInstanceOf(FormData);
        expect(JSON.parse(form.get('template')).name).toBe('GoSkillUp default certificate');
        expect(form.get('background').name).toBe('bg.png');
    });

    test('server errors and preview errors read in Thai', () => {
        expect(templateError({ error: { code: 'INVALID_TEMPLATE', field: 'background', message: 'Invalid certificate template.' } })).toMatch(/ภาพพื้นหลัง/);
        expect(templateError({ error: { code: 'PAYLOAD_TOO_LARGE' } })).toBe('ไฟล์ใหญ่เกินกำหนด');
        expect(previewMessage({ status: 503, error: { code: 'PDF_UNAVAILABLE' } })).toMatch(/ระบบสร้าง PDF ยังไม่พร้อม/);
        expect(previewMessage({ status: 0 })).toMatch(/เชื่อมต่อไม่ได้/);
    });
});

describe('list', () => {
    test('default first; its delete is disabled with the reason; preview error shows a red box with retry', async () => {
        routeApi();
        global.fetch.mockResolvedValue({ ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({ error: { code: 'PDF_UNAVAILABLE', message: 'APP_URL is required for PDF preview.' } }) });
        wrap(<TemplateList user={ADMIN} />);
        const table = await screen.findByRole('table', { name: 'รายการแม่แบบใบประกาศ' });
        expect(await within(table).findByText('GoSkillUp default certificate')).toBeInTheDocument();
        const menuFor = (name) => within(table).getAllByRole('button', { name: new RegExp(name) }).find((b) => b.getAttribute('aria-haspopup'));
        await userEvent.click(menuFor('GoSkillUp default'));
        expect(await screen.findByRole('menuitem', { name: /^ลบ/ })).toHaveAttribute('aria-disabled', 'true');
        await userEvent.click(screen.getByRole('menuitem', { name: 'ดูตัวอย่าง PDF' }));
        const dialog = await screen.findByRole('dialog', { name: 'ตัวอย่างใบประกาศ (PDF)' });
        expect(await within(dialog).findByText(/ระบบสร้าง PDF ยังไม่พร้อม/)).toBeInTheDocument();
        expect(screen.queryByText(/APP_URL/)).not.toBeInTheDocument();
        global.fetch.mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'application/pdf' }, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลองใหม่' }));
        expect(await within(dialog).findByTitle('ตัวอย่าง PDF ของ GoSkillUp default certificate')).toHaveAttribute('src', 'blob:preview');
    });

    test('make default and delete', async () => {
        const calls = [];
        routeApi({
            'PATCH /api/admin/certificate-templates/2': (path, options) => { calls.push(['PATCH', options.body]); return ok({ template: { ...OTHER, isDefault: true } }); },
            'DELETE /api/admin/certificate-templates/2': () => { calls.push(['DELETE']); return ok({ ok: true }); },
        });
        wrap(<TemplateList user={ADMIN} />);
        const table = await screen.findByRole('table');
        await within(table).findByText('QA 4f แม่แบบ');
        const menu = () => within(table).getAllByRole('button', { name: /QA 4f แม่แบบ/ }).find((b) => b.getAttribute('aria-haspopup'));
        await userEvent.click(menu());
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ตั้งเป็นค่าเริ่มต้น' }));
        await waitFor(() => expect(calls[0]).toEqual(['PATCH', { isDefault: true }]));
        await userEvent.click(menu());
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบแม่แบบนี้' });
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลบแม่แบบ' }));
        await waitFor(() => expect(calls[1]).toEqual(['DELETE']));
    });
});

describe('editor', () => {
    test('invalid positions block the save; a marker moves with the arrow keys; PATCH sends fields 0–1', async () => {
        const patches = [];
        routeApi({ 'PATCH /api/admin/certificate-templates/2': (path, options) => { patches.push(options.body); return ok({ template: OTHER }); } });
        wrap(<TemplateEditor user={ADMIN} editId="2" />);
        // numbers show for the selected field only; pick QR on the canvas
        await userEvent.click(await screen.findByRole('button', { name: /^QR ตรวจสอบ อยู่ที่/ }));
        const x = screen.getByLabelText('QR ตรวจสอบ แนวนอน (%)');
        await userEvent.clear(x);
        await userEvent.type(x, '120');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแม่แบบ' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('ยังบันทึกไม่ได้ มี 1 จุดที่ต้องแก้');
        expect(patches).toHaveLength(0);
        await userEvent.clear(x);
        await userEvent.type(x, '80');
        const marker = screen.getByRole('button', { name: /^QR ตรวจสอบ อยู่ที่ 80% จากซ้าย/ });
        marker.focus();
        await userEvent.keyboard('{ArrowRight}{ArrowRight}');
        expect(x).toHaveValue('81');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแม่แบบ' }));
        await waitFor(() => expect(patches).toHaveLength(1));
        expect(patches[0].fields.qr).toEqual({ x: 0.81, y: 0.83, width: 0.1 });
        expect(patches[0]).not.toHaveProperty('backgroundUrl');
    });

    test('a stored (private) background says it shows in the PDF preview; preview is disabled while edited', async () => {
        routeApi();
        wrap(<TemplateEditor user={ADMIN} editId="2" />);
        expect(await screen.findByText('พื้นหลังที่อัปโหลดดูได้ในตัวอย่าง PDF')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ดูตัวอย่าง PDF' })).toBeEnabled();
        await userEvent.type(screen.getByRole('textbox', { name: 'ชื่อผู้ลงนาม' }), 'x');
        expect(screen.getByRole('button', { name: 'บันทึกก่อนดูตัวอย่าง' })).toBeDisabled();
    });

    test('a refused image comes back as a Thai reason', async () => {
        routeApi({ 'POST /api/admin/certificate-templates': () => fail(400, 'INVALID_TEMPLATE', 'Invalid certificate template.', 'background') });
        wrap(<TemplateEditor user={ADMIN} editId={null} />);
        await userEvent.type(await screen.findByLabelText(/^ชื่อแม่แบบ/), 'QA 4f แม่แบบใหม่');
        await userEvent.type(screen.getByRole('textbox', { name: 'ชื่อผู้ลงนาม' }), 'คิวเอ');
        // Figma order: signature first, then the background picture
        await userEvent.upload(document.querySelectorAll('input[type="file"]')[1], new File(['x'], 'bg.png', { type: 'image/png' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแม่แบบ' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('ไฟล์ภาพพื้นหลังใช้ไม่ได้');
        const [, options] = apiFetch.mock.calls.find(([, o]) => o?.method === 'POST');
        expect(options.body).toBeInstanceOf(FormData);
    });

    test('no background: the Figma default look with the fields drawn as text; sample data; chips select a field', async () => {
        routeApi();
        wrap(<TemplateEditor user={ADMIN} editId={null} />);
        const canvas = await screen.findByRole('group', { name: 'ตำแหน่งข้อมูลบนใบประกาศ' });
        expect(within(canvas).getByText('ใบประกาศนียบัตร')).toBeInTheDocument();
        expect(within(canvas).getByText('มอบให้ไว้เพื่อแสดงว่า')).toBeInTheDocument();
        expect(within(canvas).getByText('ตรวจสอบได้')).toBeInTheDocument();
        expect(within(canvas).getByText('{ชื่อผู้เรียน}')).toBeInTheDocument();
        expect(within(canvas).getByText('{ชั่วโมง} ชั่วโมง')).toBeInTheDocument();
        await userEvent.type(screen.getByRole('textbox', { name: 'ชื่อผู้ลงนาม' }), 'ปวีณา ทองดี');
        await userEvent.click(screen.getByRole('tab', { name: 'ข้อมูลตัวอย่าง' }));
        expect(within(canvas).getByText('สมชาย ใจดี')).toBeInTheDocument();
        expect(within(canvas).getByText('ปวีณา ทองดี')).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: /ตำแหน่งของแต่ละข้อมูล/ })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: '{เลขที่}' }));
        expect(screen.getByLabelText('เลขที่ แนวนอน (%)')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^เลขที่ อยู่ที่/ })).toHaveAttribute('aria-pressed', 'true');
    });

    test('a position error on a field that is not selected selects that field', async () => {
        const patches = [];
        routeApi({ 'PATCH /api/admin/certificate-templates/2': (path, options) => { patches.push(options.body); return ok({ template: OTHER }); } });
        wrap(<TemplateEditor user={ADMIN} editId="2" />);
        await userEvent.click(await screen.findByRole('button', { name: /^QR ตรวจสอบ อยู่ที่/ }));
        await userEvent.clear(screen.getByLabelText('QR ตรวจสอบ ขนาด (%)'));
        await userEvent.type(screen.getByLabelText('QR ตรวจสอบ ขนาด (%)'), 'abc');
        await userEvent.click(screen.getByRole('button', { name: '{ชื่อผู้เรียน}' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแม่แบบ' }));
        expect(await screen.findByLabelText('QR ตรวจสอบ ขนาด (%)')).toHaveAttribute('aria-invalid', 'true');
        expect(patches).toHaveLength(0);
    });
});
