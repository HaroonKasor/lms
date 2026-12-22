/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import ForcedChangeView, { validateForcedChange } from './ForcedChangeView';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
const mockClearUser = jest.fn();
jest.mock('@/lib/auth', () => ({ clearUser: (...a) => mockClearUser(...a) }));

const ok = (data = { ok: true }) => Promise.resolve({ ok: true, status: 200, data });
const fail = (status, code, message, field = null) => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field } });

const navigate = jest.fn();
const renderView = (next = '/dashboard') =>
    render(
        <ToastProvider>
            <ForcedChangeView next={next} navigate={navigate} />
        </ToastProvider>,
    );
const fill = async (current, next, confirm) => {
    if (current) await userEvent.type(screen.getByLabelText(/^รหัสผ่านปัจจุบัน/), current);
    if (next) await userEvent.type(screen.getByLabelText(/^รหัสผ่านใหม่/), next);
    if (confirm) await userEvent.type(screen.getByLabelText(/^ยืนยันรหัสผ่านใหม่/), confirm);
};
const submit = () => userEvent.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));

beforeEach(() => jest.clearAllMocks());

test('validation: required, policy, same as current, mismatch', () => {
    expect(validateForcedChange({ current: '', next: '', confirm: '' })).toEqual({ current: 'กรอกรหัสผ่านปัจจุบัน', next: 'กรอกรหัสผ่าน', confirm: 'กรอกรหัสผ่านใหม่อีกครั้ง' });
    expect(validateForcedChange({ current: 'abc12345', next: 'abc12345', confirm: 'abc12345' }).next).toBe('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน');
    expect(validateForcedChange({ current: 'old12345', next: 'abcdefgh', confirm: 'abcdefgh' }).next).toBe('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
    expect(validateForcedChange({ current: 'old12345', next: 'new12345', confirm: 'new12346' })).toEqual({ confirm: 'รหัสผ่านทั้งสองช่องไม่ตรงกัน' });
    expect(validateForcedChange({ current: 'old12345', next: 'new12345', confirm: 'new12345' })).toEqual({});
});

test('nothing is sent while a field is wrong; the only page chrome is logo + logout', async () => {
    renderView();
    await submit();
    expect(await screen.findByText('กรอกรหัสผ่านปัจจุบัน')).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    expect(
        screen
            .getAllByRole('button')
            .map((b) => b.textContent)
            .filter(Boolean),
    ).toEqual(expect.arrayContaining(['ออกจากระบบ', 'บันทึกรหัสผ่านใหม่']));
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

test('success calls only POST /api/me/password, then continues to next', async () => {
    apiFetch.mockImplementation(() => ok());
    renderView('/admin-dashboard/question-bank');
    await fill('old12345', 'new12345', 'new12345');
    await submit();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/admin-dashboard/question-bank'));
    expect(apiFetch.mock.calls).toEqual([['/api/me/password', { method: 'POST', body: { currentPassword: 'old12345', newPassword: 'new12345' } }]]);
    expect(screen.getByText('เปลี่ยนรหัสผ่านแล้ว กำลังพาไปต่อ…')).toHaveAttribute('role', 'status');
});

test('a wrong current password lands on its field; rate limits show above the button', async () => {
    apiFetch.mockImplementationOnce(() => fail(400, 'WRONG_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 'currentPassword'));
    renderView();
    await fill('bad12345', 'new12345', 'new12345');
    await submit();
    expect(await screen.findByText('รหัสผ่านปัจจุบันไม่ถูกต้อง')).toBeInTheDocument();
    expect(screen.getByLabelText(/^รหัสผ่านปัจจุบัน/)).toHaveAttribute('aria-invalid', 'true');
    expect(navigate).not.toHaveBeenCalled();

    apiFetch.mockImplementationOnce(() => Promise.resolve({ ok: false, status: 429, data: null, error: { status: 429, code: 'RATE_LIMITED', message: 'x', retryAfter: 120 } }));
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('ลองบ่อยเกินไป ลองใหม่ได้ในอีก 2 นาที');
});

test('the server policy message lands on the new password', async () => {
    apiFetch.mockImplementationOnce(() => fail(400, 'INVALID_PASSWORD', 'รหัสผ่านไม่ตรงตามนโยบาย', 'newPassword'));
    renderView();
    await fill('old12345', 'new12345', 'new12345');
    await submit();
    expect(await screen.findByText('รหัสผ่านไม่ตรงตามนโยบาย')).toBeInTheDocument();
    expect(screen.getByLabelText(/^รหัสผ่านใหม่/)).toHaveAttribute('aria-invalid', 'true');
});

test('logout uses the one other allowed API and goes to the login page', async () => {
    apiFetch.mockImplementation(() => ok());
    renderView();
    await userEvent.click(screen.getByRole('button', { name: 'ออกจากระบบ' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login?loggedOut=1'));
    expect(apiFetch.mock.calls[0][0]).toBe('/api/auth/logout');
    expect(mockClearUser).toHaveBeenCalled();
});
