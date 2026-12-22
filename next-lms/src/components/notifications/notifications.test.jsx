/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }), usePathname: () => '/notifications' }));

import { ToastProvider } from '@/components/ui/Toast';
import NotificationsView, { actionHref, notificationIcon, relativeTime } from './NotificationsView';

const ITEMS = [
    { id: 1, type: 'CERTIFICATE_ISSUED', title: 'ออกใบประกาศแล้ว', message: 'Google Sheets', actionUrl: '/certificates', createdAt: new Date(Date.now() - 2 * 3600e3).toISOString(), readAt: null },
    { id: 2, type: 'ENROLLMENT_APPROVED', title: 'อนุมัติการลงทะเบียนแล้ว', message: '', actionUrl: 'https://evil.example', createdAt: '2026-10-18T00:00:00.000Z', readAt: '2026-10-19T00:00:00.000Z' },
];
const page = (items, unread = 1, total = items.length) => ({ ok: true, status: 200, data: { items, totalCount: total, unreadCount: unread } });

function setup(fetcher) {
    return render(
        <ToastProvider>
            <NotificationsView fetcher={fetcher} />
        </ToastProvider>,
    );
}

describe('helpers', () => {
    it('icons by type, safe links only, relative times', () => {
        expect(notificationIcon({ type: 'CERTIFICATE_ISSUED' }).tone).toMatch(/success/);
        expect(notificationIcon({ type: 'COURSE_EXPIRING' }).tone).toMatch(/warn/);
        expect(actionHref({ actionUrl: '/certificates' })).toBe('/certificates');
        expect(actionHref({ actionUrl: 'https://evil.example' })).toBeNull();
        expect(actionHref({ actionUrl: '/\\evil.example' })).toBeNull();
        expect(actionHref({ actionUrl: 'javascript:alert(1)' })).toBeNull();
        const now = Date.parse('2026-11-13T12:00:00Z');
        expect(relativeTime('2026-11-13T10:00:00Z', now)).toBe('2 ชม. ก่อน');
        expect(relativeTime('2026-11-12T10:00:00Z', now)).toBe('เมื่อวาน');
        expect(relativeTime('2026-11-10T10:00:00Z', now)).toBe('3 วันก่อน');
        expect(relativeTime('2026-10-18T10:00:00Z', now)).toBe('18 ต.ค.');
    });
});

describe('NotificationsView (L4.1 / L4.2 / L4.3)', () => {
    it('list: unread badge, links only for same-site actions, opening marks read', async () => {
        const fetcher = jest.fn(async (url) => (url.startsWith('/api/notifications?') ? page(ITEMS) : { ok: true, data: { success: true } }));
        setup(fetcher);
        expect(screen.getByRole('status', { name: 'กำลังโหลดการแจ้งเตือน' })).toBeInTheDocument();
        await act(async () => {});
        expect(screen.getByLabelText('ยังไม่อ่าน 1 รายการ')).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /ออกใบประกาศแล้ว/ });
        expect(link).toHaveAttribute('href', '/certificates');
        expect(screen.queryByRole('link', { name: /อนุมัติ/ })).not.toBeInTheDocument();
        fireEvent.click(link);
        expect(fetcher).toHaveBeenCalledWith('/api/notifications', { method: 'PATCH', body: { action: 'MARK_READ', notificationId: 1 } });
        expect(screen.queryByLabelText(/ยังไม่อ่าน \d+ รายการ/)).not.toBeInTheDocument();
    });

    it('mark all read: PATCH, success toast, button disabled after', async () => {
        const fetcher = jest.fn(async (url) => (url.startsWith('/api/notifications?') ? page(ITEMS) : { ok: true, data: { success: true, count: 1 } }));
        setup(fetcher);
        await act(async () => {});
        const button = screen.getByRole('button', { name: 'ทำเครื่องหมายอ่านทั้งหมด' });
        await act(async () => fireEvent.click(button));
        expect(fetcher).toHaveBeenCalledWith('/api/notifications', { method: 'PATCH', body: { action: 'MARK_ALL_READ' } });
        expect(await screen.findByText('ทำเครื่องหมายอ่านทั้งหมดแล้ว')).toBeInTheDocument();
        expect(button).toBeDisabled();
    });

    it('mark all read failure keeps the unread state and says so', async () => {
        const fetcher = jest.fn(async (url) => (url.startsWith('/api/notifications?') ? page(ITEMS) : { ok: false, status: 500, error: {} }));
        setup(fetcher);
        await act(async () => {});
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'ทำเครื่องหมายอ่านทั้งหมด' })));
        expect(await screen.findByText('ทำเครื่องหมายไม่สำเร็จ ลองใหม่อีกครั้ง')).toBeInTheDocument();
        expect(screen.getByLabelText('ยังไม่อ่าน 1 รายการ')).toBeInTheDocument();
    });

    it('unread tab asks the API for unread only; its empty state differs from "all" empty', async () => {
        const fetcher = jest.fn(async (url) => (url.includes('filter=UNREAD') ? page([], 0) : page([], 0)));
        setup(fetcher);
        expect(await screen.findByText('ยังไม่มีการแจ้งเตือน')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('tab', { name: /ยังไม่อ่าน/ }));
        expect(await screen.findByText('ไม่มีการแจ้งเตือนที่ยังไม่อ่าน')).toBeInTheDocument();
        expect(fetcher.mock.calls.some(([url]) => url.includes('filter=UNREAD'))).toBe(true);
    });

    it('error with retry; load more appends', async () => {
        const fetcher = jest
            .fn()
            .mockResolvedValueOnce({ ok: false, status: 500, error: {} })
            .mockResolvedValueOnce(page([ITEMS[0]], 1, 2))
            .mockResolvedValueOnce(page([ITEMS[1]], 1, 2));
        setup(fetcher);
        const alert = await screen.findByRole('alert');
        fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
        await screen.findByText('ออกใบประกาศแล้ว');
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'ดูเพิ่ม' })));
        expect(screen.getByText('อนุมัติการลงทะเบียนแล้ว')).toBeInTheDocument();
        expect(fetcher.mock.calls[2][0]).toMatch(/page=2/);
    });

    it('titles and messages are text', async () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        setup(async () => page([{ ...ITEMS[0], title: evil, message: evil }]));
        expect((await screen.findAllByText(evil)).length).toBe(2);
        expect(document.querySelector('img[onerror]')).toBeNull();
    });
});
