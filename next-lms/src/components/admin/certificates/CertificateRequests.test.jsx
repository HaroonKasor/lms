/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import CertificateRequests from './CertificateRequests';
import { toRow } from './model';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/admin-dashboard/learn/certificate-request' }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล', role: 'admin' };
const req = (id, first, course) => ({
    id,
    status: 'pending',
    createdAt: '2026-11-01T00:00:00Z',
    enrollment: { id: id * 10, userId: id, completedAt: '2026-10-28T03:00:00Z', courses: { id: course.id, title: course.title }, organization_users: { users: { username: `u${id}`, profile: { firstName: first, lastName: 'ทดสอบ' } } } },
});
const SAFETY = { id: 1, title: 'ความปลอดภัยในที่ทำงาน' };
const PDPA = { id: 2, title: 'PDPA สำหรับพนักงาน' };
const REQUESTS = [req(1, 'สมชาย', SAFETY), req(2, 'วิภา', PDPA), req(3, 'กมล', SAFETY)];

let calls;
function routeApi({ list = () => Promise.resolve({ ok: true, status: 200, data: { total: 3, requests: REQUESTS } }), patch } = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        calls.push({ method: options.method || 'GET', path, body: options.body });
        if ((options.method || 'GET') === 'GET') return list();
        return patch ? patch(options) : Promise.resolve({ ok: true, status: 200, data: { requests: [] } });
    });
}
const renderPage = () => render(<ToastProvider><CertificateRequests user={ADMIN} /></ToastProvider>);

beforeEach(() => jest.clearAllMocks());

test('toRow reads only display fields', () => {
    expect(toRow(REQUESTS[0])).toEqual({ id: '1', name: 'สมชาย ทดสอบ', username: 'u1', courseId: '1', courseTitle: 'ความปลอดภัยในที่ทำงาน', completedAt: '2026-10-28T03:00:00Z', completedText: '28 ต.ค. 69', createdAt: '2026-11-01T00:00:00Z' });
});

test('list, course filter and the count', async () => {
    routeApi();
    renderPage();
    expect(await screen.findByText('สมชาย ทดสอบ')).toBeInTheDocument();
    expect(screen.getByText(/จาก 3 /)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'คอร์ส' }));
    await userEvent.click(await screen.findByRole('option', { name: 'PDPA สำหรับพนักงาน' }));
    expect(screen.getByText(/จาก 1 /)).toBeInTheDocument();
});

test('row reject confirms first and sends one id', async () => {
    routeApi();
    renderPage();
    await screen.findByText('สมชาย ทดสอบ');
    const row = screen.getByRole('group', { name: 'คำสั่งของ สมชาย ทดสอบ' });
    await userEvent.click(within(row).getByRole('button', { name: 'ไม่อนุมัติ' }));
    const dialog = await screen.findByRole('dialog', { name: 'ไม่อนุมัติใบประกาศ 1 รายการ?' });
    expect(within(dialog).getByText('ความปลอดภัยในที่ทำงาน')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'ไม่อนุมัติ 1 รายการ' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ requestIds: [1], decision: 'rejected' });
});

test('bulk approve sends every selected id in one call', async () => {
    routeApi();
    renderPage();
    await screen.findByText('สมชาย ทดสอบ');
    await userEvent.click(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }));
    // The bulk bar's "อนุมัติ" is the first of that name (rows follow in the table).
    await userEvent.click(screen.getAllByRole('button', { name: 'อนุมัติ' })[0]);
    const dialog = await screen.findByRole('dialog', { name: 'อนุมัติใบประกาศ 3 รายการ?' });
    expect(within(dialog).getByText('สมชาย ทดสอบ และอีก 2 คน')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'อนุมัติ 3 รายการ' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ requestIds: [1, 2, 3], decision: 'approved' });
    expect(await screen.findByText('อนุมัติใบประกาศแล้ว 3 รายการ')).toBeInTheDocument();
});

test('empty and error states', async () => {
    routeApi({ list: () => Promise.resolve({ ok: true, status: 200, data: { total: 0, requests: [] } }) });
    const { unmount } = renderPage();
    expect(await screen.findByText('ไม่มีคำขอใบประกาศที่รออนุมัติ')).toBeInTheDocument();
    unmount();
    routeApi({ list: () => Promise.resolve({ ok: false, status: 500, data: null, error: { status: 500, code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง' } }) });
    renderPage();
    expect(await screen.findByText('โหลดคำขอใบประกาศไม่สำเร็จ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
});
