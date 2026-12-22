/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { adminNav, filterNavForRole, flattenNav, activeHrefFor, groupKeyFor, navRoleOf, ADMIN, INSTRUCTOR } from './adminNav';
import PublicShell from './PublicShell';
import LearnerShell from './LearnerShell';
import AdminShell from './AdminShell';

jest.mock('next/navigation', () => ({
    usePathname: () => '/dashboard',
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
}));

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const learner = { id: 1, fullName: 'นภัสสร มีสุข', role: 'learner' };
const admin = { id: 2, fullName: 'สมศรี มั่นคง', role: 'admin' };
const instructor = { id: 3, fullName: 'ครูเอ ใจดี', role: 'instructor' };

describe('admin nav config', () => {
    it('maps session roles', () => {
        expect(navRoleOf(admin)).toBe(ADMIN);
        expect(navRoleOf(instructor)).toBe(INSTRUCTOR);
        expect(navRoleOf(learner)).toBeNull();
        expect(navRoleOf(null)).toBeNull();
    });

    it('gives admins everything and nothing to learners', () => {
        expect(flattenNav(filterNavForRole(adminNav, ADMIN))).toHaveLength(flattenNav(adminNav).length);
        expect(filterNavForRole(adminNav, null)).toEqual([]);
    });

    it('follows the product order: top-level rows, groups that hold their pages', () => {
        expect(adminNav.map((entry) => entry.label)).toEqual(['แดชบอร์ด', 'ผู้ใช้และกลุ่ม', 'การจัดการสื่อ', 'จัดการคอร์ส', 'จัดการผู้เรียน', 'รายงาน', 'AI และแชต', 'หนังสืออิเล็กทรอนิกส์', 'ระบบ']);
        expect(adminNav.find((e) => e.key === 'reports').children.at(-1).label).toBe('บันทึกการใช้งาน');
        expect(adminNav.find((e) => e.key === 'media').children.find((c) => c.key === 'media-categories').roles).toEqual([ADMIN]);
        expect(groupKeyFor(adminNav, '/admin-dashboard/report/audit-log')).toBe('reports');
        expect(groupKeyFor(adminNav, '/admin-dashboard')).toBeNull();
    });

    it('shows instructors only their pages and drops empty groups', () => {
        const nav = filterNavForRole(adminNav, INSTRUCTOR);
        const labels = flattenNav(nav).map((i) => i.label);
        expect(labels).toEqual(expect.arrayContaining(['แดชบอร์ด', 'หมวดหมู่คอร์ส', 'คอร์ส', 'สถานะผู้เรียน', 'สื่อ', 'รายงานสถานะผู้เรียน']));
        expect(labels).not.toEqual(expect.arrayContaining(['ผู้ใช้']));
        expect(labels).not.toContain('ผู้ใช้');
        expect(labels).not.toContain('บันทึกการใช้งาน');
        expect(labels).not.toContain('รายงาน xAPI (LRS)');
        expect(labels).not.toContain('หมวดหมู่สื่อ');
        // Phase 6 gap 9: instructors manage their own books and lesson packages.
        expect(nav.map((entry) => entry.key)).toEqual(['dashboard', 'media', 'courses', 'learners', 'reports', 'e-publication']);
        expect(nav.find((entry) => entry.key === 'learners').children.map((c) => c.label)).toEqual(['สถานะผู้เรียน']);
        expect(nav.find((entry) => entry.key === 'courses').children.map((c) => c.label)).toEqual(['หมวดหมู่คอร์ส', 'คอร์ส', 'คลังข้อสอบ', 'สร้างบทเรียน']);
        expect(activeHrefFor(nav, '/admin-dashboard/question-bank')).toBe('/admin-dashboard/question-bank');
        // Every href is unique and points under /admin-dashboard.
        const hrefs = flattenNav(adminNav).map((i) => i.href);
        expect(new Set(hrefs).size).toBe(hrefs.length);
        hrefs.forEach((href) => expect(href.startsWith('/admin-dashboard')).toBe(true));
    });

    it('finds the active item by the longest matching href', () => {
        expect(activeHrefFor(adminNav, '/admin-dashboard')).toBe('/admin-dashboard');
        expect(activeHrefFor(adminNav, '/admin-dashboard/media/categories')).toBe('/admin-dashboard/media/categories');
        expect(activeHrefFor(adminNav, '/admin-dashboard/media/12/edit')).toBe('/admin-dashboard/media');
        expect(activeHrefFor(adminNav, '/admin-dashboard/learn/course/5/')).toBe('/admin-dashboard/learn/course');
        expect(activeHrefFor(adminNav, '/elsewhere')).toBeNull();
    });
});

describe('AdminShell', () => {
    beforeEach(() => window.localStorage.clear());

    it('renders only the instructor items and opens the group that holds the active page', () => {
        wrap(
            <AdminShell user={instructor} activeHref="/admin-dashboard/report/learner-status" title="รายงานสถานะผู้เรียน">
                <p>เนื้อหา</p>
            </AdminShell>,
        );
        const nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        expect(within(nav).queryByRole('link', { name: 'ผู้ใช้' })).not.toBeInTheDocument();
        expect(within(nav).getByRole('button', { name: 'รายงาน' })).toHaveAttribute('aria-expanded', 'true');
        expect(within(nav).getByRole('link', { name: 'รายงานสถานะผู้เรียน' })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('heading', { level: 1, name: 'รายงานสถานะผู้เรียน' })).toBeInTheDocument();
    });

    it('collapses and expands a group with its button', async () => {
        const user = userEvent.setup();
        wrap(<AdminShell user={admin} activeHref="/admin-dashboard">x</AdminShell>);
        const nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        const group = within(nav).getByRole('button', { name: 'AI และแชต' });
        expect(group).toHaveAttribute('aria-expanded', 'false');
        await user.click(group);
        expect(group).toHaveAttribute('aria-expanded', 'true');
        expect(within(nav).getByRole('link', { name: 'วิเคราะห์แชต' })).toBeVisible();
        const panel = document.getElementById(group.getAttribute('aria-controls'));
        expect(panel).toBeVisible();
        await user.click(group);
        expect(group).toHaveAttribute('aria-expanded', 'false');
        expect(panel).not.toBeVisible();
    });

    it('toggles a group with Enter and Space (disclosure buttons)', async () => {
        const user = userEvent.setup();
        wrap(<AdminShell user={admin} activeHref="/admin-dashboard">x</AdminShell>);
        const nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        const group = within(nav).getByRole('button', { name: 'ผู้ใช้และกลุ่ม' });
        group.focus();
        await user.keyboard('{Enter}');
        expect(group).toHaveAttribute('aria-expanded', 'true');
        await user.tab();
        expect(within(nav).getByRole('link', { name: 'กลุ่ม' })).toHaveFocus();
        group.focus();
        await user.keyboard(' ');
        expect(group).toHaveAttribute('aria-expanded', 'false');
    });

    it('remembers open groups per user, and always opens the current page group', async () => {
        const user = userEvent.setup();
        const first = wrap(<AdminShell user={admin} activeHref="/admin-dashboard/report/audit-log">x</AdminShell>);
        let nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        expect(within(nav).getByRole('button', { name: 'รายงาน' })).toHaveAttribute('aria-expanded', 'true');
        expect(within(nav).getByRole('button', { name: 'ระบบ' })).toHaveAttribute('aria-expanded', 'false');
        await user.click(within(nav).getByRole('button', { name: 'ระบบ' }));
        await user.click(within(nav).getByRole('button', { name: 'รายงาน' }));
        expect(within(nav).getByRole('button', { name: 'รายงาน' })).toHaveAttribute('aria-expanded', 'false');
        expect(JSON.parse(window.localStorage.getItem('gsu.admin.nav.2'))).toEqual(['system']);
        first.unmount();

        // next page load: the current page's group opens again, the stored one stays open
        const second = wrap(<AdminShell user={admin} activeHref="/admin-dashboard/report/audit-log">x</AdminShell>);
        nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        expect(within(nav).getByRole('button', { name: 'รายงาน' })).toHaveAttribute('aria-expanded', 'true');
        expect(within(nav).getByRole('button', { name: 'ระบบ' })).toHaveAttribute('aria-expanded', 'true');
        second.unmount();

        // another user on the same browser starts from their own state
        wrap(<AdminShell user={{ ...admin, id: 99 }} activeHref="/admin-dashboard">x</AdminShell>);
        nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
        expect(within(nav).getByRole('button', { name: 'ระบบ' })).toHaveAttribute('aria-expanded', 'false');
    });

    it('survives blocked or broken storage', async () => {
        const user = userEvent.setup();
        window.localStorage.setItem('gsu.admin.nav.2', '{not json');
        const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        try {
            wrap(<AdminShell user={admin} activeHref="/admin-dashboard">x</AdminShell>);
            const nav = screen.getAllByRole('navigation', { name: 'เมนูหลังบ้าน' })[0];
            const group = within(nav).getByRole('button', { name: 'ระบบ' });
            expect(group).toHaveAttribute('aria-expanded', 'false');
            await act(async () => user.click(group));
            expect(group).toHaveAttribute('aria-expanded', 'true');
        } finally {
            spy.mockRestore();
        }
    });
});

describe('skip link', () => {
    it('is the first tab stop and points at <main id="main">', async () => {
        const user = userEvent.setup();
        wrap(
            <LearnerShell user={learner}>
                <p>เนื้อหา</p>
            </LearnerShell>,
        );
        await user.tab();
        const skip = screen.getByRole('link', { name: 'ข้ามไปเนื้อหาหลัก' });
        expect(skip).toHaveFocus();
        expect(skip).toHaveAttribute('href', '#main');
        expect(document.getElementById('main').tagName).toBe('MAIN');
    });
});

describe('mobile drawer', () => {
    it('opens from the menu button, traps focus, closes on Esc and returns focus', async () => {
        const user = userEvent.setup();
        wrap(
            <LearnerShell user={learner} activeHref="/my-courses">
                <p>เนื้อหา</p>
            </LearnerShell>,
        );
        const opener = screen.getByRole('button', { name: 'เปิดเมนู' });
        await user.click(opener);
        const dialog = screen.getByRole('dialog', { name: 'เมนู' });
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(within(dialog).getByRole('link', { name: 'คอร์สของฉัน' })).toHaveAttribute('aria-current', 'page');

        for (let i = 0; i < 12; i += 1) {
            await user.tab();
            expect(dialog).toContainElement(document.activeElement);
        }
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
    });

    it('public drawer offers register and login when logged out', async () => {
        const user = userEvent.setup();
        wrap(<PublicShell>x</PublicShell>);
        await user.click(screen.getByRole('button', { name: 'เปิดเมนู' }));
        const dialog = screen.getByRole('dialog', { name: 'เมนู' });
        expect(within(dialog).getByRole('link', { name: 'สมัครฟรี' })).toHaveAttribute('href', '/register');
        expect(within(dialog).getByRole('link', { name: 'เข้าสู่ระบบ' })).toHaveAttribute('href', '/login');
    });
});

describe('header account state', () => {
    it('shows login and register when logged out, the account menu when logged in', () => {
        const { unmount } = wrap(<PublicShell>x</PublicShell>);
        expect(screen.getAllByRole('link', { name: 'เข้าสู่ระบบ' }).length).toBeGreaterThan(0);
        unmount();
        wrap(<PublicShell user={learner}>x</PublicShell>);
        expect(screen.queryByRole('link', { name: 'เข้าสู่ระบบ' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เมนูบัญชีของ นภัสสร มีสุข' })).toHaveAttribute('aria-haspopup', 'menu');
    });

    it('offers "หลังบ้าน" only to staff', async () => {
        const user = userEvent.setup();
        const { unmount } = wrap(<LearnerShell user={learner}>x</LearnerShell>);
        await user.click(screen.getByRole('button', { name: /เมนูบัญชีของ/ }));
        expect(screen.queryByRole('menuitem', { name: 'หลังบ้าน' })).not.toBeInTheDocument();
        expect(screen.getByRole('menuitem', { name: 'ออกจากระบบ' })).toBeInTheDocument();
        unmount();
        wrap(<LearnerShell user={admin}>x</LearnerShell>);
        await user.click(screen.getByRole('button', { name: /เมนูบัญชีของ/ }));
        expect(screen.getByRole('menuitem', { name: 'หลังบ้าน' })).toBeInTheDocument();
    });

    it('announces unread notifications on the bell', () => {
        wrap(<LearnerShell user={learner} unreadCount={3}>x</LearnerShell>);
        expect(screen.getByRole('link', { name: 'การแจ้งเตือน ยังไม่อ่าน 3 รายการ' })).toHaveAttribute('href', '/notifications');
    });
});
