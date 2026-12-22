/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import CookieConsent from './CookieConsent';
import { COOKIE_SETTINGS_EVENT, LEGACY_COOKIE_SETTINGS_EVENT, buildConsent, parseConsent } from './cookieConsentStore';

const KEY = 'skillup_cookie_consent';
const BAR = 'การใช้คุกกี้';

function clearConsent() {
    localStorage.clear();
    document.cookie = `${KEY}=; Path=/; Max-Age=0`;
}

const mount = (policyVersion = 'v1') =>
    render(
        <ToastProvider>
            <CookieConsent policyVersion={policyVersion} />
        </ToastProvider>,
    );

beforeEach(() => {
    clearConsent();
    global.fetch = jest.fn(() => Promise.resolve({ ok: true }));
});

describe('consent store', () => {
    it('reads only consents for this schema and policy version', () => {
        const saved = buildConsent({ analytics: true, marketing: false }, { policyVersion: 'v1', consentId: 'id' });
        expect(saved).toMatchObject({ version: 1, policyVersion: 'v1', choice: 'custom', categories: { necessary: true, analytics: true, marketing: false } });
        expect(parseConsent(JSON.stringify(saved), 'v1')).toMatchObject({ choice: 'custom' });
        expect(parseConsent(JSON.stringify(saved), 'v2')).toBeNull();
        expect(parseConsent(JSON.stringify({ ...saved, version: 2 }), 'v1')).toBeNull();
        expect(parseConsent('{not json', 'v1')).toBeNull();
    });

    it('still accepts a consent written by the legacy banner', () => {
        const legacy = { consentId: 'x', version: 1, policyVersion: '2026-04-16', choice: 'essential', timestamp: '2026-05-01T00:00:00.000Z', source: 'banner_reject', categories: { necessary: true, analytics: false, marketing: false } };
        expect(parseConsent(JSON.stringify(legacy), '2026-04-16')).toMatchObject({ choice: 'essential' });
    });
});

describe('CookieConsent', () => {
    it('shows one bar on first visit; reject saves essential-only and hides it', async () => {
        const user = userEvent.setup();
        mount();
        const bar = screen.getByRole('region', { name: BAR });
        // Equal prominence: same variant classes on accept and reject.
        expect(within(bar).getByRole('button', { name: 'ยอมรับทั้งหมด' }).className).toBe(within(bar).getByRole('button', { name: 'ปฏิเสธที่ไม่จำเป็น' }).className);
        await user.click(within(bar).getByRole('button', { name: 'ปฏิเสธที่ไม่จำเป็น' }));
        expect(screen.queryByRole('region', { name: BAR })).not.toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(KEY))).toMatchObject({ choice: 'essential', policyVersion: 'v1', categories: { analytics: false, marketing: false } });
        expect(document.cookie).toContain(`${KEY}=`);
        expect(global.fetch).toHaveBeenCalledWith('/api/cookie-consent', expect.objectContaining({ method: 'POST' }));
        expect(await screen.findByText('บันทึกการตั้งค่าคุกกี้แล้ว')).toBeInTheDocument();
    });

    it('settings: choose categories, save, and re-open from the footer event with the saved state', async () => {
        const user = userEvent.setup();
        mount();
        await user.click(screen.getByRole('button', { name: 'ตั้งค่า' }));
        const dialog = screen.getByRole('dialog', { name: 'การตั้งค่าคุกกี้' });
        expect(within(dialog).getByText('เปิดตลอด')).toBeInTheDocument();
        await user.click(within(dialog).getByRole('switch', { name: 'การตลาด' }));
        await user.click(within(dialog).getByRole('button', { name: 'บันทึกการตั้งค่า' }));
        expect(JSON.parse(localStorage.getItem(KEY))).toMatchObject({ choice: 'custom', categories: { analytics: false, marketing: true } });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        act(() => window.dispatchEvent(new CustomEvent(COOKIE_SETTINGS_EVENT)));
        const again = screen.getByRole('dialog', { name: 'การตั้งค่าคุกกี้' });
        expect(within(again).getByRole('switch', { name: 'การตลาด' })).toHaveAttribute('aria-checked', 'true');
        expect(within(again).getByRole('switch', { name: 'วิเคราะห์การใช้งาน' })).toHaveAttribute('aria-checked', 'false');
        await user.keyboard('{Escape}');
        act(() => window.dispatchEvent(new Event(LEGACY_COOKIE_SETTINGS_EVENT)));
        expect(screen.getByRole('dialog', { name: 'การตั้งค่าคุกกี้' })).toBeInTheDocument();
    });

    it('a saved consent hides the bar; a policy version bump shows it again', async () => {
        localStorage.setItem(KEY, JSON.stringify(buildConsent({ analytics: true, marketing: true }, { policyVersion: 'v1' })));
        const { unmount } = mount('v1');
        expect(screen.queryByRole('region', { name: BAR })).not.toBeInTheDocument();
        unmount();
        mount('v2');
        expect(screen.getByRole('region', { name: BAR })).toBeInTheDocument();
    });
});
