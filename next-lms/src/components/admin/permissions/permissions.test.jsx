/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import Forbidden from './Forbidden';
import { loginHref, useSessionGuard } from './SessionExpired';

describe('loginHref', () => {
    test('keeps same-site paths and their query', () => {
        expect(loginHref('/admin-dashboard/manage-user/users', '?status=trash')).toBe(
            `/login?${new URLSearchParams({ next: '/admin-dashboard/manage-user/users?status=trash' })}`,
        );
    });
    test('never lets `next` leave the site', () => {
        expect(loginHref('//evil.example/x')).toBe(`/login?${new URLSearchParams({ next: '/admin-dashboard' })}`);
        expect(loginHref('https://evil.example')).toBe(`/login?${new URLSearchParams({ next: '/admin-dashboard' })}`);
        expect(loginHref('/ok', 'not-a-query')).toBe(`/login?${new URLSearchParams({ next: '/ok' })}`);
    });
});

describe('Forbidden (403)', () => {
    test('one heading and one way back, no sign-in wording', () => {
        render(<Forbidden />);
        expect(screen.getByRole('heading', { name: '403 · คุณไม่มีสิทธิ์เข้าหน้านี้' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปแดชบอร์ด' })).toHaveAttribute('href', '/admin-dashboard');
        expect(screen.queryByText(/เข้าสู่ระบบ/)).not.toBeInTheDocument();
    });
});

describe('useSessionGuard (401)', () => {
    test('opens only on 401; 403 and other failures are left to the caller', () => {
        const { result } = renderHook(() => useSessionGuard());
        expect(result.current.check({ ok: false, status: 403 })).toBe(false);
        expect(result.current.check({ ok: true, status: 200 })).toBe(false);
        expect(result.current.expired).toBe(false);
        let hit;
        act(() => {
            hit = result.current.check({ ok: false, status: 401 });
        });
        expect(hit).toBe(true);
        expect(result.current.expired).toBe(true);
    });

    test('the dialog reads differently from 403 and offers sign-in', () => {
        function Probe() {
            const guard = useSessionGuard();
            return (
                <>
                    <button type="button" onClick={() => guard.check({ ok: false, status: 401 })}>
                        probe
                    </button>
                    {guard.dialog}
                </>
            );
        }
        render(<Probe />);
        act(() => screen.getByRole('button', { name: 'probe' }).click());
        expect(screen.getByRole('dialog', { name: 'เซสชันหมดอายุ เข้าสู่ระบบอีกครั้ง' })).toBeInTheDocument();
        expect(screen.getByText('งานที่ยังไม่บันทึกในหน้านี้จะหายไป')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeInTheDocument();
    });
});
