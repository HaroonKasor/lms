/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';

const mockRouter = { refresh: jest.fn(), replace: jest.fn(), push: jest.fn() };
let mockPathname = '/courses/46';
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => mockPathname,
}));
const mockAuth = { getUser: jest.fn(() => null), clearUser: jest.fn(), saveUser: jest.fn(), setRememberMePreference: jest.fn(), beginChatSession: jest.fn() };
jest.mock('@/lib/auth', () => ({
    getUser: (...a) => mockAuth.getUser(...a),
    clearUser: (...a) => mockAuth.clearUser(...a),
    saveUser: (...a) => mockAuth.saveUser(...a),
    setRememberMePreference: (...a) => mockAuth.setRememberMePreference(...a),
    beginChatSession: (...a) => mockAuth.beginChatSession(...a),
}));

// Real apiFetch (so the 401 hook path is the production one); fetch is mocked.
const { apiFetch } = jest.requireActual('@/lib/client/apiFetch');
const LoginView = require('./LoginView').default;
const RegisterView = require('./RegisterView').default;
const { ForgotView, ResetView } = require('./PasswordViews');
const { CheckEmailView } = require('./VerifyViews');
const SessionExpiredHost = require('./SessionExpiredHost').default;

function fakeResponse(status, body, headers = {}) {
    const map = new Map(Object.entries({ 'content-type': 'application/json', ...headers }).map(([k, v]) => [k.toLowerCase(), v]));
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name) => map.get(String(name).toLowerCase()) ?? null },
        json: async () => body,
        text: async () => (body === null ? '' : JSON.stringify(body)),
    };
}
function reply(status, body, headers = {}) {
    return Promise.resolve(fakeResponse(status, body, headers));
}
const calls = () => global.fetch.mock.calls.map(([url, init]) => ({ url, method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null }));
const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockPathname = '/courses/46';
});

describe('login (B7.1)', () => {
    it('signs in once, refreshes the legacy cache, and goes to the validated next', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        let resolve;
        global.fetch.mockImplementation(() => new Promise((r) => { resolve = r; }));
        wrap(<LoginView next="/courses/46?enroll=1" navigate={navigate} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'demo-learner');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'secret-1');
        const submit = screen.getByRole('button', { name: 'เข้าสู่ระบบ' });
        await user.click(submit);
        await user.click(submit);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(calls()[0]).toEqual({ url: '/api/auth/login', method: 'POST', body: { username: 'demo-learner', password: 'secret-1', rememberMe: false } });
        await act(async () => resolve(fakeResponse(200, { success: true, user: { id: 7, role: 'learner' } })));
        expect(mockAuth.clearUser).toHaveBeenCalled();
        expect(mockAuth.saveUser).toHaveBeenCalledWith({ id: 7, role: 'learner' }, { remember: false });
        expect(navigate).toHaveBeenCalledWith('/courses/46?enroll=1');
    });

    it.each([
        ['//evil.example/x', '/dashboard'],
        ['https://evil.example', '/dashboard'],
        ['javascript:alert(1)', '/dashboard'],
        ['/login?next=/x', '/dashboard'],
    ])('a hostile next %p is ignored (→ %p)', async (next, expected) => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        global.fetch.mockImplementation(() => reply(200, { success: true, user: { id: 7, role: 'learner' } }));
        wrap(<LoginView next={next} navigate={navigate} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'a@b.co');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'x');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(navigate).toHaveBeenCalledWith(expected);
        expect(screen.getByRole('link', { name: 'ดำเนินการต่อด้วย Google' }).getAttribute('href')).toBe('/api/auth/google/start?rm=0');
    });

    it('admins and instructors land on the admin dashboard', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        global.fetch.mockImplementation(() => reply(200, { success: true, user: { id: 1, role: 'instructor' } }));
        wrap(<LoginView navigate={navigate} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'demo-instructor');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'x');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(navigate).toHaveBeenCalledWith('/admin-dashboard');
    });

    it('empty fields show field errors and send nothing', async () => {
        const user = userEvent.setup();
        wrap(<LoginView navigate={jest.fn()} />);
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(screen.getByText('กรอกอีเมล')).toBeInTheDocument();
        expect(screen.getByText('กรอกรหัสผ่าน')).toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('wrong credentials → one generic toast; 429 shows the wait', async () => {
        const user = userEvent.setup();
        global.fetch
            .mockImplementationOnce(() => reply(401, { error: 'Invalid username or password' }))
            .mockImplementationOnce(() => reply(429, { error: 'Too many login attempts.' }, { 'retry-after': '300' }));
        wrap(<LoginView navigate={jest.fn()} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'nobody@example.test');
        const pw = screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' });
        await user.type(pw, 'x');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(await screen.findByText('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”')).toBeInTheDocument();
        expect(pw).toHaveValue('');
        await user.type(pw, 'y');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(await screen.findByText('มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก ลองใหม่ได้ในอีก 5 นาที')).toBeInTheDocument();
    });

    it('EMAIL_NOT_VERIFIED → resend action with a cooldown; the reply never says whether the account exists', async () => {
        const user = userEvent.setup();
        global.fetch
            .mockImplementationOnce(() => reply(403, { error: { code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email before signing in.' } }))
            .mockImplementationOnce(() => reply(200, { success: true }));
        wrap(<LoginView navigate={jest.fn()} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'new@example.test');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'abcd1234');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        const box = (await screen.findByText('ยังไม่ได้ยืนยันอีเมล')).closest('[role="status"]');
        expect(box).toHaveTextContent('เปิดลิงก์ยืนยันในอีเมลก่อนเข้าสู่ระบบ');
        await user.click(within(box).getByRole('button', { name: 'ส่งอีเมลยืนยันอีกครั้ง' }));
        expect(calls()[1]).toEqual({ url: '/api/auth/resend-verification', method: 'POST', body: { email: 'new@example.test' } });
        const cooling = await within(box).findByRole('button', { name: /ส่งอีกครั้งใน 1:00|ส่งอีกครั้งใน 0:5\d/ });
        expect(cooling).toBeDisabled();
        expect(screen.getByText('ส่งอีเมลยืนยันแล้ว ถ้าบัญชียังไม่ได้ยืนยัน')).toBeInTheDocument();
    });

    it('ACCOUNT_CLOSED has its own message', async () => {
        const user = userEvent.setup();
        global.fetch.mockImplementationOnce(() => reply(403, { error: { code: 'ACCOUNT_CLOSED', message: 'closed' } }));
        wrap(<LoginView navigate={jest.fn()} />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'x@example.test');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'abcd1234');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
        expect(await screen.findByText('บัญชีนี้ถูกปิดแล้ว ติดต่อผู้ดูแลระบบถ้าต้องการเปิดใช้อีกครั้ง')).toBeInTheDocument();
    });

    it('?timeout=1 renders B7.7 and "ใช้บัญชีอื่น" keeps a safe next', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        wrap(<LoginView timeout next="/courses/46" navigate={navigate} />);
        expect(screen.getByText('เซสชันหมดอายุ')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เข้าสู่ระบบอีกครั้ง' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ใช้บัญชีอื่น' }));
        expect(mockAuth.clearUser).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith('/login?next=%2Fcourses%2F46');
    });

    it('Google errors and logout arrive as toasts', async () => {
        wrap(<LoginView googleError="google_email_unverified" navigate={jest.fn()} />);
        expect(await screen.findByText(/ยังไม่ได้ยืนยันกับ Google/)).toBeInTheDocument();
    });
});

describe('register (B7.3)', () => {
    async function fill(user, { name = 'นภัสสร มีสุข', email = 'napat@example.test', password = 'abcd1234', terms = true } = {}) {
        if (name) await user.type(screen.getByRole('textbox', { name: /ชื่อ-นามสกุล/ }), name);
        if (email) await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), email);
        if (password) await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), password);
        if (terms) await user.click(screen.getByRole('checkbox'));
    }

    it('inline field errors before sending, including the terms box', async () => {
        const user = userEvent.setup();
        wrap(<RegisterView navigate={jest.fn()} />);
        await fill(user, { name: '', email: 'bad', password: 'abc 1234', terms: false });
        await user.click(screen.getByRole('button', { name: 'สมัครฟรี' }));
        expect(screen.getByText('กรอกชื่อ-นามสกุล')).toBeInTheDocument();
        expect(screen.getByText(/รูปแบบอีเมลไม่ถูกต้อง/)).toBeInTheDocument();
        expect(screen.getByText('รหัสผ่านต้องไม่มีช่องว่าง')).toBeInTheDocument();
        expect(screen.getByText(/ยอมรับข้อกำหนดการใช้งาน/)).toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('success → B7.5 with the email and the after-verify next kept (no password stored)', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        global.fetch.mockImplementation(() => reply(200, { success: true, verificationRequired: true, user: { id: 9 } }));
        wrap(<RegisterView next="/courses/46?enroll=1" navigate={navigate} />);
        await fill(user);
        await user.click(screen.getByRole('button', { name: 'สมัครฟรี' }));
        const body = calls()[0].body;
        expect(body).toEqual({ username: expect.stringMatching(/^napat-[a-z0-9]{5}$/), email: 'napat@example.test', password: 'abcd1234', fullName: 'นภัสสร มีสุข' });
        expect(navigate).toHaveBeenCalledWith('/verify-email');
        expect(window.sessionStorage.getItem('gsu_pending_verify_email')).toBe('napat@example.test');
        expect(window.localStorage.getItem('gsu_after_verify_next')).toBe('/courses/46?enroll=1');
        expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toMatch(/abcd1234/);
    });

    it('a username clash retries with a new username; a taken email lands on the email field', async () => {
        const user = userEvent.setup();
        global.fetch
            .mockImplementationOnce(() => reply(409, { error: 'Username already taken' }))
            .mockImplementationOnce(() => reply(409, { error: 'Email already registered' }));
        wrap(<RegisterView navigate={jest.fn()} />);
        await fill(user);
        await user.click(screen.getByRole('button', { name: 'สมัครฟรี' }));
        expect(global.fetch).toHaveBeenCalledTimes(2);
        expect(calls()[0].body.username).not.toBe(calls()[1].body.username);
        expect(await screen.findByText(/อีเมลนี้มีบัญชีแล้ว/)).toBeInTheDocument();
    });

    it('password policy error from the server lands on the password field', async () => {
        const user = userEvent.setup();
        global.fetch.mockImplementationOnce(() => reply(400, { error: 'Password must contain both letters and numbers' }));
        wrap(<RegisterView navigate={jest.fn()} />);
        await fill(user);
        await user.click(screen.getByRole('button', { name: 'สมัครฟรี' }));
        expect(await screen.findByText('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข')).toBeInTheDocument();
    });
});

describe('check email (B7.5) resend cooldown', () => {
    it('resend is locked for 60 s after a send and survives a remount', async () => {
        const user = userEvent.setup();
        window.sessionStorage.setItem('gsu_pending_verify_email', 'napat@example.test');
        global.fetch.mockImplementation(() => reply(200, { success: true }));
        const { unmount } = wrap(<CheckEmailView />);
        expect(screen.getByText('napat@example.test')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ส่งอีเมลอีกครั้ง' }));
        expect(await screen.findByRole('button', { name: /ส่งอีเมลอีกครั้งใน/ })).toBeDisabled();
        expect(global.fetch).toHaveBeenCalledTimes(1);
        unmount();
        wrap(<CheckEmailView />);
        expect(screen.getByRole('button', { name: /ส่งอีเมลอีกครั้งใน/ })).toBeDisabled();
    });
});

describe('forgot (B8.1 → B8.3) and reset (B8.6 → B8.9)', () => {
    it('forgot shows the same screen for any email and locks resend', async () => {
        const user = userEvent.setup();
        global.fetch.mockImplementation(() => reply(200, { success: true, message: 'If the email is registered…' }));
        wrap(<ForgotView />);
        await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'nobody@example.test');
        await user.click(screen.getByRole('button', { name: 'ส่งลิงก์ตั้งรหัสผ่านใหม่' }));
        expect(await screen.findByRole('heading', { name: 'ตรวจสอบอีเมลของคุณ' })).toBeInTheDocument();
        expect(screen.getByText('ถ้าอีเมลนี้มีบัญชี เราจะส่งลิงก์ไปให้')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /ส่งอีกครั้งใน/ })).toBeDisabled();
    });

    it('reset: live checklist, policy messages, then B8.9 and the cache cleared', async () => {
        const user = userEvent.setup();
        global.fetch.mockImplementation(() => reply(200, { success: true }));
        wrap(<ResetView token="tok_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG" />);
        const field = screen.getByLabelText(/^รหัสผ่านใหม่/, { selector: 'input' });
        await user.type(field, 'abcdefgh');
        expect(screen.getByText('มีทั้งตัวอักษรและตัวเลข').closest('li')).toHaveTextContent('ยังไม่ผ่าน');
        await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
        expect(screen.getByText('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข')).toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
        await user.clear(field);
        await user.type(field, 'Abcd1234!xyz');
        await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
        expect(calls()[0]).toEqual({ url: '/api/auth/reset-password', method: 'POST', body: { token: 'tok_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG', password: 'Abcd1234!xyz', confirmPassword: 'Abcd1234!xyz' } });
        expect(await screen.findByRole('heading', { name: 'เปลี่ยนรหัสผ่านแล้ว' })).toBeInTheDocument();
        expect(screen.getByText('เราออกจากระบบทุกอุปกรณ์ให้แล้ว')).toBeInTheDocument();
        expect(mockAuth.clearUser).toHaveBeenCalled();
    });

    it('reset: a dead link (or no token) shows "ขอลิงก์ใหม่"', async () => {
        const user = userEvent.setup();
        global.fetch.mockImplementation(() => reply(400, { error: 'Invalid or expired reset link' }));
        const { unmount } = wrap(<ResetView token="tok_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG" />);
        await user.type(screen.getByLabelText(/^รหัสผ่านใหม่/, { selector: 'input' }), 'Abcd1234');
        await user.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
        expect(await screen.findByRole('link', { name: 'ขอลิงก์ใหม่' })).toHaveAttribute('href', '/forgot-password');
        unmount();
        wrap(<ResetView token="" />);
        expect(screen.getByRole('heading', { name: 'ลิงก์ตั้งรหัสผ่านใช้ไม่ได้' })).toBeInTheDocument();
    });
});

describe('session expired (B7.7) on an apiFetch 401', () => {
    it('opens in place for a signed-in visitor, signs in again, refreshes', async () => {
        const user = userEvent.setup();
        mockAuth.getUser.mockReturnValue({ id: 5, email: 'me@example.test' });
        global.fetch
            .mockImplementationOnce(() => reply(401, { error: 'Unauthorized' }))
            .mockImplementationOnce(() => reply(200, { success: true, user: { id: 5, role: 'learner' } }));
        wrap(<SessionExpiredHost navigate={jest.fn()} />);
        await act(async () => { await apiFetch('/api/enrollments', { method: 'POST', body: {} }); });
        const dialog = await screen.findByRole('dialog', { name: 'เข้าสู่ระบบอีกครั้ง' });
        expect(within(dialog).getByRole('textbox', { name: /อีเมล/ })).toHaveValue('me@example.test');
        await user.type(within(dialog).getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'secret-1');
        await user.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบอีกครั้ง' }));
        expect(await screen.findByText('เข้าสู่ระบบแล้ว ทำรายการต่อได้เลย')).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(mockRouter.refresh).toHaveBeenCalled();
    });

    it('a different account reloads instead of mixing data', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        mockAuth.getUser.mockReturnValue({ id: 5, email: 'me@example.test' });
        global.fetch
            .mockImplementationOnce(() => reply(401, null))
            .mockImplementationOnce(() => reply(200, { success: true, user: { id: 6, role: 'learner' } }));
        wrap(<SessionExpiredHost navigate={navigate} />);
        await act(async () => { await apiFetch('/api/x'); });
        const dialog = await screen.findByRole('dialog', { name: 'เข้าสู่ระบบอีกครั้ง' });
        await user.clear(within(dialog).getByRole('textbox', { name: /อีเมล/ }));
        await user.type(within(dialog).getByRole('textbox', { name: /อีเมล/ }), 'other@example.test');
        await user.type(within(dialog).getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'x');
        await user.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบอีกครั้ง' }));
        expect(navigate).toHaveBeenCalledWith('/');
    });

    it('"ใช้บัญชีอื่น" signs out and goes to /login with a safe next', async () => {
        const user = userEvent.setup();
        const navigate = jest.fn();
        mockAuth.getUser.mockReturnValue({ id: 5 });
        global.fetch.mockImplementationOnce(() => reply(401, null)).mockImplementationOnce(() => reply(200, { success: true }));
        wrap(<SessionExpiredHost navigate={navigate} />);
        await act(async () => { await apiFetch('/api/x'); });
        await user.click(await screen.findByRole('button', { name: 'ใช้บัญชีอื่น' }));
        expect(calls()[1]).toEqual(expect.objectContaining({ url: '/api/auth/logout', method: 'POST' }));
        expect(mockAuth.clearUser).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith('/login?next=%2F');
    });

    it('stays closed for anonymous visitors and on auth pages', async () => {
        global.fetch.mockImplementation(() => reply(401, null));
        mockAuth.getUser.mockReturnValue(null);
        const { unmount } = wrap(<SessionExpiredHost navigate={jest.fn()} />);
        await act(async () => { await apiFetch('/api/x'); });
        expect(screen.queryByRole('dialog')).toBeNull();
        unmount();
        mockAuth.getUser.mockReturnValue({ id: 5 });
        mockPathname = '/login';
        wrap(<SessionExpiredHost navigate={jest.fn()} />);
        await act(async () => { await apiFetch('/api/x'); });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a per-call onUnauthorized (e.g. the login form) never opens it', async () => {
        mockAuth.getUser.mockReturnValue({ id: 5 });
        global.fetch.mockImplementation(() => reply(401, null));
        wrap(<SessionExpiredHost navigate={jest.fn()} />);
        await act(async () => { await apiFetch('/api/auth/login', { method: 'POST', body: {}, onUnauthorized: () => undefined }); });
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
