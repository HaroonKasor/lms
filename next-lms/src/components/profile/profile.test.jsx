/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import { clearUser } from '@/lib/auth';
import ProfileFrame from './ProfileFrame';
import PersonalSection from './PersonalSection';
import SecuritySection from './SecuritySection';
import NotificationsSection from './NotificationsSection';
import DataSection from './DataSection';
import {
    avatarErrorText, avatarProblem, closeAccountBody, exportFileName, newPasswordRules, passwordFormErrors, profileChanges, validateProfile,
} from './rules';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
let mockPath = '/profile';
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter, usePathname: () => mockPath }));
jest.mock('@/lib/client/apiFetch', () => ({
    apiFetch: jest.fn(),
    normaliseError: (status, body) => ({ code: body?.error?.code || `HTTP_${status}`, message: body?.error?.message || 'ผิดพลาด' }),
}));
jest.mock('@/lib/auth', () => ({ clearUser: jest.fn() }));
jest.mock('@/components/shells/LearnerShell', () => function LearnerShell({ children }) {
    return <div data-testid="learner-shell">{children}</div>;
});
jest.mock('@/components/shells/PublicShell', () => function PublicShell({ children }) {
    return <div data-testid="public-shell">{children}</div>;
});
jest.mock('@/components/auth/SessionExpiredHost', () => function SessionExpiredHost() {
    return null;
});

const PROFILE = {
    displayName: 'นภัสสร มีสุข', firstName: 'นภัสสร', lastName: 'มีสุข', email: 'qa@example.test', phone: null, avatarUrl: null,
    organization: null, position: null, notificationPrefs: {}, authMethods: { password: true, google: false }, emailVerified: true, createdAt: null,
};
const ok = (data, status = 200) => ({ ok: true, status, data });
const fail = (status, code, message, field) => ({ ok: false, status, data: null, error: { status, code, message, field: field || null } });

/** Route the mocked apiFetch by path + method. */
function routes(table) {
    apiFetch.mockImplementation(async (path, options = {}) => {
        const key = `${options.method || 'GET'} ${path}`;
        const handler = table[key];
        if (!handler) throw new Error(`unexpected ${key}`);
        return typeof handler === 'function' ? handler(options) : handler;
    });
}

const renderIn = (section, path = '/profile') => {
    mockPath = path;
    return render(
        <ToastProvider>
            <ProfileFrame user={{ fullName: 'นภัสสร มีสุข' }}>{section}</ProfileFrame>
        </ToastProvider>,
    );
};

beforeEach(() => {
    jest.clearAllMocks();
    apiFetch.mockReset();
});

describe('rules', () => {
    it('validates required names and the API limits', () => {
        expect(validateProfile({ firstName: '', lastName: 'x', phone: '1'.repeat(21) })).toEqual({ firstName: 'กรอกชื่อ', phone: 'เบอร์โทรศัพท์ยาวได้ไม่เกิน 20 ตัวอักษร' });
        expect(validateProfile({ firstName: 'ก', lastName: 'ข' })).toEqual({});
    });

    it('sends only changed fields; a cleared optional field is null', () => {
        expect(profileChanges({ firstName: ' นภัสสร ', lastName: 'ใหม่', phone: '', organization: '', position: 'HR' }, { ...PROFILE, phone: '081', position: null }))
            .toEqual({ lastName: 'ใหม่', phone: null, position: 'HR' });
    });

    it('avatar: type and 5 MB checked before upload; legacy English errors in Thai', () => {
        expect(avatarProblem({ type: 'image/png', size: 8.4 * 1024 * 1024 })).toBe('ไฟล์ใหญ่เกิน 5 MB เลือกไฟล์ที่เล็กกว่านี้');
        expect(avatarProblem({ type: 'image/gif', size: 10 })).toBe('ใช้ได้เฉพาะไฟล์ JPG, PNG หรือ WebP');
        expect(avatarProblem({ type: 'image/webp', size: 10 })).toBeNull();
        expect(avatarErrorText({ status: 400, data: { error: 'Image content does not match its type' } })).toBe('ไฟล์นี้ไม่ใช่รูปภาพที่ถูกต้อง');
        expect(avatarErrorText({ status: 400, data: { error: 'Image is too large (max 5MB)' } })).toBe('ไฟล์ใหญ่เกิน 5 MB เลือกไฟล์ที่เล็กกว่านี้');
    });

    it('password checklist: policy + not the email + not the current password', () => {
        const rules = (pw) => Object.fromEntries(newPasswordRules(pw, { email: 'a1b2c3d4@x.th', current: 'Old12345' }).map((r) => [r.id, r.met]));
        expect(rules('short1')).toMatchObject({ length: false });
        expect(rules('Old12345')).toMatchObject({ notCurrent: false });
        expect(rules('Fresh2026x')).toEqual({ length: true, mix: true, notEmail: true, notCurrent: true });
        expect(passwordFormErrors({ current: '', next: 'Fresh2026x', confirm: 'Fresh2026y' })).toEqual({ current: 'กรอกรหัสผ่านปัจจุบัน', confirm: 'รหัสผ่านใหม่สองช่องไม่ตรงกัน' });
    });

    it('export file name from Content-Disposition, sanitised', () => {
        expect(exportFileName('attachment; filename="goskillup-data-194.json"')).toBe('goskillup-data-194.json');
        expect(exportFileName('attachment; filename="../../evil.exe"')).toBe('goskillup-data.json');
        expect(exportFileName(null)).toBe('goskillup-data.json');
    });

    it('close-account body: password accounts send the password; Google-only only the exact phrase', () => {
        expect(closeAccountBody({ password: true }, 'secret1')).toEqual({ password: 'secret1' });
        expect(closeAccountBody({ password: true }, '')).toBeNull();
        expect(closeAccountBody({ password: false, google: true }, 'ปิดบัญชี')).toEqual({ confirmText: 'ปิดบัญชี' });
        expect(closeAccountBody({ password: false, google: true }, 'ลบบัญชี')).toBeNull();
    });
});

describe('frame', () => {
    it('loading skeleton, then the error box with retry, then the form', async () => {
        const user = userEvent.setup();
        let resolve;
        apiFetch.mockImplementationOnce(() => new Promise((r) => {
            resolve = r;
        }));
        renderIn(<PersonalSection />);
        expect(screen.getByRole('status', { name: 'กำลังโหลดโปรไฟล์' })).toBeInTheDocument();
        await act(async () => resolve(fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง')));
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('โหลดข้อมูลโปรไฟล์ไม่สำเร็จ');
        apiFetch.mockResolvedValueOnce(ok({ profile: PROFILE }));
        await user.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByLabelText(/^ชื่อ\*?$/)).toHaveValue('นภัสสร');
    });

    it('the section menu marks the current page', async () => {
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        renderIn(<PersonalSection />, '/profile/security');
        expect(screen.getByRole('link', { name: 'ความปลอดภัย' })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: 'ข้อมูลส่วนตัว' })).not.toHaveAttribute('aria-current');
    });
});

describe('B9.1–B9.3 personal', () => {
    it('save is off until something changes; saving PATCHes the changes and says "บันทึกแล้ว"', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'PATCH /api/me/profile': (opts) => ok({ profile: { ...PROFILE, ...opts.body, displayName: `${opts.body.firstName ?? PROFILE.firstName} ${PROFILE.lastName}` } }),
        });
        renderIn(<PersonalSection />);
        const save = await screen.findByRole('button', { name: 'บันทึก' });
        expect(save).toBeDisabled();
        const first = screen.getByLabelText(/^ชื่อ\*?$/);
        await user.clear(first);
        await user.type(first, 'แนน');
        expect(screen.getByLabelText('ชื่อที่แสดง')).toHaveAttribute('placeholder', 'แนน มีสุข'); // empty display name falls back to first + last
        expect(save).toBeEnabled();
        await user.click(save);
        expect(apiFetch).toHaveBeenCalledWith('/api/me/profile', { method: 'PATCH', body: { firstName: 'แนน' } });
        expect(await screen.findByText('บันทึกแล้ว')).toBeInTheDocument();
        expect(mockRouter.refresh).toHaveBeenCalled();
        expect(save).toBeDisabled();
    });

    it('a required name left empty blocks saving with a field error', async () => {
        const user = userEvent.setup();
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        renderIn(<PersonalSection />);
        await screen.findByRole('button', { name: 'บันทึก' });
        await user.clear(screen.getByDisplayValue('มีสุข'));
        expect(screen.getByText('กรอกนามสกุล')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    });

    it('the API refusing a field shows it on that field', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'PATCH /api/me/profile': fail(400, 'INVALID_PROFILE', 'Invalid profile field.', 'phone'),
        });
        renderIn(<PersonalSection />);
        await user.type(await screen.findByPlaceholderText('08x-xxx-xxxx'), '<script>');
        await user.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('เบอร์โทรศัพท์ไม่ถูกต้อง')).toBeInTheDocument();
    });

    it('B9.2: an avatar over 5 MB is refused before any upload', async () => {
        const user = userEvent.setup({ applyAccept: false });
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        const { container } = renderIn(<PersonalSection />);
        await screen.findByRole('button', { name: 'บันทึก' });
        const big = new File([new Uint8Array(8)], 'profile-photo.png', { type: 'image/png' });
        Object.defineProperty(big, 'size', { value: 8.4 * 1024 * 1024 });
        await user.upload(container.querySelector('input[type="file"]'), big);
        expect((await screen.findAllByText(/ไฟล์ใหญ่เกิน/)).length).toBeGreaterThan(0);
        expect(apiFetch).toHaveBeenCalledTimes(1); // only the profile GET
    });

    it('a valid avatar uploads as multipart and replaces the picture', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'POST /api/me/avatar': ok({ avatarUrl: '/api/uploads/image?file=avatar-1.png' }),
        });
        const { container } = renderIn(<PersonalSection />);
        await screen.findByRole('button', { name: 'บันทึก' });
        await user.upload(container.querySelector('input[type="file"]'), new File([new Uint8Array(8)], 'me.png', { type: 'image/png' }));
        expect(await screen.findByText('เปลี่ยนรูปโปรไฟล์แล้ว')).toBeInTheDocument();
        const [, options] = apiFetch.mock.calls.find(([path]) => path === '/api/me/avatar');
        expect(options.body).toBeInstanceOf(FormData);
    });
});

describe('B9.4 security', () => {
    it('a wrong current password is shown on that field; success clears the form', async () => {
        const user = userEvent.setup();
        let attempt = 0;
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'POST /api/me/password': () => (attempt++ === 0 ? fail(400, 'WRONG_PASSWORD', 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 'currentPassword') : ok({ ok: true })),
        });
        renderIn(<SecuritySection />, '/profile/security');
        await user.type(await screen.findByLabelText(/รหัสผ่านปัจจุบัน/), 'Old12345');
        await user.type(screen.getByLabelText(/^รหัสผ่านใหม่/), 'Fresh2026x');
        await user.type(screen.getByLabelText(/ยืนยันรหัสผ่านใหม่/), 'Fresh2026x');
        expect(screen.getByText('ไม่ซ้ำกับรหัสผ่านเดิม')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));
        expect(await screen.findByText('รหัสผ่านปัจจุบันไม่ถูกต้อง')).toBeInTheDocument();
        expect(apiFetch).toHaveBeenLastCalledWith('/api/me/password', { method: 'POST', body: { currentPassword: 'Old12345', newPassword: 'Fresh2026x' } });
        await user.click(screen.getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));
        expect(await screen.findByText('เปลี่ยนรหัสผ่านแล้ว')).toBeInTheDocument();
        expect(screen.getByLabelText(/รหัสผ่านปัจจุบัน/)).toHaveValue('');
    });

    it('nothing is sent while the checklist fails', async () => {
        const user = userEvent.setup();
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        renderIn(<SecuritySection />, '/profile/security');
        await user.type(await screen.findByLabelText(/รหัสผ่านปัจจุบัน/), 'Old12345');
        await user.type(screen.getByLabelText(/^รหัสผ่านใหม่/), 'Old12345');
        await user.click(screen.getByRole('button', { name: 'เปลี่ยนรหัสผ่าน' }));
        expect(apiFetch).toHaveBeenCalledTimes(1);
    });

    it('Google-only: no password card, the Google card, and sign out of all devices after a confirm', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: { ...PROFILE, authMethods: { password: false, google: true } } }),
            'POST /api/me/sign-out-everywhere': ok({ ok: true }),
        });
        renderIn(<SecuritySection />, '/profile/security');
        expect(await screen.findByText('บัญชี Google')).toBeInTheDocument();
        expect(screen.queryByText('เปลี่ยนรหัสผ่าน')).toBeNull();
        expect(screen.queryByText('Chrome · Windows')).toBeNull(); // no device list (owner decision)
        await user.click(screen.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' }));
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' }));
        await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/login?loggedOut=1'));
        expect(clearUser).toHaveBeenCalled();
    });
});

describe('B9.5 notifications', () => {
    it('loading, then a toggle PUTs all three and says what changed; a failure puts it back', async () => {
        const user = userEvent.setup();
        let putCount = 0;
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'GET /api/me/notification-prefs': ok({ prefs: { courseReminders: true, certificateIssued: true, newCourseAnnouncements: true } }),
            'PUT /api/me/notification-prefs': (opts) => (putCount++ === 0 ? ok({ prefs: opts.body }) : fail(429, 'RATE_LIMITED', 'ช้าลงหน่อย')),
        });
        renderIn(<NotificationsSection />, '/profile/notifications');
        const sw = await screen.findByRole('switch', { name: 'มีคอร์สใหม่' });
        expect(sw).toHaveAttribute('aria-checked', 'true');
        await user.click(sw);
        expect(apiFetch).toHaveBeenLastCalledWith('/api/me/notification-prefs', { method: 'PUT', body: { courseReminders: true, newCourseAnnouncements: false, certificateIssued: true } });
        expect(await screen.findByText('ปิดอีเมลคอร์สใหม่แล้ว')).toBeInTheDocument();
        const reminders = screen.getByRole('switch', { name: 'คอร์สใกล้หมดเวลาเรียน' });
        await user.click(reminders);
        expect(await screen.findByText('ทำรายการบ่อยเกินไป รอสักครู่แล้วลองใหม่')).toBeInTheDocument();
        expect(reminders).toHaveAttribute('aria-checked', 'true');
    });

    it('a failed load shows the error box with retry', async () => {
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }), 'GET /api/me/notification-prefs': fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง') });
        renderIn(<NotificationsSection />, '/profile/notifications');
        expect(within(await screen.findByRole('alert')).getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
    });
});

describe('B9.6 / B9.7 my data and close account', () => {
    it('download saves the JSON the API returns', async () => {
        const user = userEvent.setup();
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        const headers = new Map([['content-type', 'application/json'], ['content-disposition', 'attachment; filename="goskillup-data-194.json"']]);
        global.fetch = jest.fn(async () => ({ ok: true, status: 200, headers: { get: (name) => headers.get(name.toLowerCase()) ?? null }, blob: async () => new Blob(['{}']) }));
        URL.createObjectURL = jest.fn(() => 'blob:x');
        URL.revokeObjectURL = jest.fn();
        const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        renderIn(<DataSection />, '/profile/data');
        await user.click(await screen.findByRole('button', { name: 'ดาวน์โหลด' }));
        expect(global.fetch).toHaveBeenCalledWith('/api/me/data-export', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
        expect(await screen.findByText('ดาวน์โหลดข้อมูลแล้ว')).toBeInTheDocument();
        expect(click).toHaveBeenCalled();
        click.mockRestore();
    });

    it('says "ปิดบัญชี" everywhere, never "ลบ"', async () => {
        const user = userEvent.setup();
        routes({ 'GET /api/me/profile': ok({ profile: PROFILE }) });
        const { container } = renderIn(<DataSection />, '/profile/data');
        await user.click(await screen.findByRole('button', { name: 'ปิดบัญชี' }));
        await screen.findByRole('dialog');
        expect(document.body.textContent).not.toMatch(/ลบบัญชี|ลบถาวร/);
        expect(container.textContent).toContain('ปิดบัญชี');
    });

    it('password account: the password is required; a wrong one is a field error; success shows the closed screen', async () => {
        const user = userEvent.setup();
        let attempt = 0;
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'POST /api/me/close-account': () => (attempt++ === 0 ? fail(400, 'WRONG_PASSWORD', 'รหัสผ่านไม่ถูกต้อง', 'password') : ok({ ok: true })),
        });
        renderIn(<DataSection />, '/profile/data');
        await user.click(await screen.findByRole('button', { name: 'ปิดบัญชี' }));
        const dialog = await screen.findByRole('dialog', { name: 'ปิดบัญชี' });
        expect(within(dialog).getByText('qa@example.test')).toBeInTheDocument();
        expect(within(dialog).getByText('ต้องการใช้บัญชีนี้อีกครั้ง ติดต่อผู้ดูแลระบบเพื่อเปิดบัญชีคืน')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'ปิดบัญชี' }));
        expect(within(dialog).getByText('กรอกรหัสผ่านเพื่อยืนยัน')).toBeInTheDocument();
        expect(apiFetch).toHaveBeenCalledTimes(1);
        await user.type(within(dialog).getByLabelText(/ใส่รหัสผ่านเพื่อยืนยัน/), 'Wrong123');
        await user.click(within(dialog).getByRole('button', { name: 'ปิดบัญชี' }));
        expect(await within(dialog).findByText('รหัสผ่านไม่ถูกต้อง')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'ปิดบัญชี' }));
        expect(await screen.findByRole('heading', { name: 'ปิดบัญชีแล้ว' })).toBeInTheDocument();
        expect(screen.getByText(/ข้อมูลการเรียนและใบประกาศของคุณยังเก็บไว้ทั้งหมด/)).toBeInTheDocument();
        expect(screen.getByTestId('public-shell')).toBeInTheDocument();
        expect(screen.queryByTestId('learner-shell')).toBeNull();
        expect(clearUser).toHaveBeenCalled();
        expect(apiFetch).toHaveBeenLastCalledWith('/api/me/close-account', { method: 'POST', body: { password: 'Wrong123' } });
    });

    it('Google-only: the button stays off until "ปิดบัญชี" is typed exactly', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: { ...PROFILE, authMethods: { password: false, google: true } } }),
            'POST /api/me/close-account': ok({ ok: true }),
        });
        renderIn(<DataSection />, '/profile/data');
        await user.click(await screen.findByRole('button', { name: 'ปิดบัญชี' }));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getByRole('button', { name: 'ปิดบัญชี' });
        expect(confirm).toBeDisabled();
        const input = within(dialog).getByRole('textbox');
        await user.type(input, 'ลบบัญชี');
        expect(confirm).toBeDisabled();
        await user.clear(input);
        await user.type(input, 'ปิดบัญชี');
        expect(confirm).toBeEnabled();
        await user.click(confirm);
        expect(apiFetch).toHaveBeenLastCalledWith('/api/me/close-account', { method: 'POST', body: { confirmText: 'ปิดบัญชี' } });
        expect(await screen.findByRole('heading', { name: 'ปิดบัญชีแล้ว' })).toBeInTheDocument();
    });
});

describe('profile follow-ups (displayName, avatar remove, Google unlink)', () => {
    it('a display name of their own is saved through PATCH { displayName }', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: PROFILE }),
            'PATCH /api/me/profile': (opts) => ok({ profile: { ...PROFILE, displayName: opts.body.displayName, customDisplayName: opts.body.displayName } }),
        });
        renderIn(<PersonalSection />);
        await user.type(await screen.findByLabelText('ชื่อที่แสดง'), 'แนน');
        await user.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/me/profile', { method: 'PATCH', body: { displayName: 'แนน' } });
    });

    it('the avatar can be removed after a confirm (DELETE /api/me/avatar)', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: { ...PROFILE, avatarUrl: '/api/uploads/image?file=a.png' } }),
            'DELETE /api/me/avatar': ok({ ok: true }),
        });
        renderIn(<PersonalSection />);
        await user.click(await screen.findByRole('button', { name: 'ลบรูป' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบรูปโปรไฟล์' });
        await user.click(within(dialog).getByRole('button', { name: 'ลบรูป' }));
        expect(await screen.findByText('ลบรูปโปรไฟล์แล้ว')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'ลบรูป' })).not.toBeInTheDocument();
    });

    it('unlinking Google with no password set shows the coded Thai reason', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: { ...PROFILE, authMethods: { password: false, google: true } } }),
            'DELETE /api/me/auth/google': Promise.resolve({ ok: false, status: 409, data: null, error: { status: 409, code: 'PASSWORD_REQUIRED', message: 'x', field: null } }),
        });
        renderIn(<SecuritySection />, '/profile/security');
        await user.click(await screen.findByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ยกเลิกการเชื่อมต่อบัญชี Google' });
        await user.click(within(dialog).getByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' }));
        expect(await screen.findByText('ตั้งรหัสผ่านก่อน จึงจะยกเลิกการเชื่อมต่อ Google ได้')).toBeInTheDocument();
    });

    it('a successful unlink removes the Google card', async () => {
        const user = userEvent.setup();
        routes({
            'GET /api/me/profile': ok({ profile: { ...PROFILE, authMethods: { password: true, google: true } } }),
            'DELETE /api/me/auth/google': ok({ ok: true, authMethods: { password: true, google: false } }),
        });
        renderIn(<SecuritySection />, '/profile/security');
        await user.click(await screen.findByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' }));
        expect(await screen.findByText('ยกเลิกการเชื่อมต่อ Google แล้ว')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'บัญชี Google' })).not.toBeInTheDocument());
    });
});
