'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, ChevronDown, LogOut, Shield, User } from 'lucide-react';
import { Avatar, Drawer, Menu, cx, useToast } from '@/components/ui';
import { focusRing, colorTransition } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { clearUser } from '@/lib/auth';
import { s } from './strings';

/**
 * Brand lockup (Figma GSU/Mark 135:2 + "GoSkillUp" in Outfit Bold,
 * tagline in blue under it on public pages). The mark file is the Figma asset.
 */
export function Logo({ href = '/', tagline = false, size = 32, className }) {
    return (
        <Link href={href} aria-label={`${s.brand} ${s.home}`} className={cx('inline-flex shrink-0 items-center gap-2 rounded-control-sm', focusRing, className)}>
            <img src="/brand/gsu-mark.svg" alt="" width={size} height={size} className="shrink-0" />
            <span className="flex flex-col">
                <span className="text-[20px] font-bold leading-[23px] text-ink" style={{ fontFamily: 'var(--font-outfit)' }}>
                    {s.brand}
                </span>
                {tagline ? <span className="text-[8px] font-medium leading-3 text-brand">{s.tagline}</span> : null}
            </span>
        </Link>
    );
}

/** First focusable element on every shell; jumps over the header to <main id="main">. */
export function SkipLink({ target = 'main' }) {
    return (
        <a
            href={`#${target}`}
            className="sr-only z-[90] rounded-control bg-brand px-4 py-2 text-body font-medium text-on-brand focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-solid focus:outline-2 focus:outline-offset-2 focus:outline-focus"
        >
            {s.skipToContent}
        </a>
    );
}

export function isStaff(user) {
    const role = String(user?.role || '').toLowerCase();
    return role === 'admin' || role === 'instructor';
}

/**
 * Account menu (Figma Learner/AccountMenu 221:5275, B9.1): who (avatar,
 * name, email when the page passes `user.email`) · โปรไฟล์ · ใบประกาศของฉัน
 * · หลังบ้าน (staff only) · ออกจากระบบ. Logging out is not destructive, so
 * it is not red (Figma). Hiding "หลังบ้าน" is only UX; the proxy guards
 * /admin-dashboard.
 */
export function UserMenu({ user, variant = 'plain', showName = true, extraItems = [] }) {
    const router = useRouter();
    const toast = useToast();
    const name = user?.fullName || user?.username || '';

    const logout = async () => {
        const result = await apiFetch('/api/auth/logout', { method: 'POST' });
        if (!result.ok && result.status !== 401) {
            toast.error(result.error.message || s.logoutFailed);
            return;
        }
        clearUser(); // legacy client cache used by the old pages
        router.replace('/login?loggedOut=1');
        router.refresh(); // drop any server-rendered data of the old session
    };

    const items = [
        { label: s.profile, icon: User, onSelect: () => router.push('/profile') },
        { label: s.myCertificates, icon: Award, onSelect: () => router.push('/certificates') },
        ...extraItems,
        ...(isStaff(user) ? [{ label: s.admin, icon: Shield, onSelect: () => router.push('/admin-dashboard') }] : []),
        { type: 'separator' },
        { label: s.logout, icon: LogOut, onSelect: logout },
    ];
    const email = typeof user?.email === 'string' ? user.email : '';
    const header = name ? (
        <div className="flex min-w-0 items-center gap-3">
            <Avatar name={name} src={user?.avatar} size="ml" className="border border-brand-tint" />
            <div className="flex min-w-0 flex-col">
                <span className="truncate text-body font-semibold text-ink">{name}</span>
                {email ? <span className="truncate text-caption text-ink-3">{email}</span> : null}
            </div>
        </div>
    ) : null;

    return (
        <Menu
            label={s.userMenu(name)}
            items={items}
            align="end"
            header={header}
            width={264}
            triggerClassName={cx(
                'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-pill text-body font-medium text-ink sm:min-h-0',
                colorTransition,
                focusRing,
                variant === 'pill' ? 'border border-line bg-surface py-1 pl-1 pr-2.5 ui-hover:bg-hover' : 'p-1 ui-hover:bg-hover',
            )}
            triggerContent={
                <>
                    <Avatar name={name} src={user?.avatar} size={variant === 'pill' ? 'sm' : 'md'} />
                    {showName ? <span className="hidden max-w-40 truncate md:inline">{name}</span> : null}
                    <ChevronDown aria-hidden="true" size={16} className="hidden shrink-0 text-ink-3 md:block" />
                </>
            }
        />
    );
}

/**
 * Header nav link with the Learner/NavTab look: 68px tall, active = blue/700
 * text with a 3px blue underline. aria-current marks the page.
 */
export function NavTab({ href, label, active }) {
    return (
        <Link
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cx(
                'relative inline-flex h-full items-center whitespace-nowrap text-body-lg font-medium outline-none',
                colorTransition,
                'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                active ? 'text-brand-strong' : 'text-ink-2 ui-hover:text-ink',
            )}
        >
            {label}
            {active ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-brand" /> : null}
        </Link>
    );
}

/** Mobile nav: a Drawer (0b) — focus trap, Esc, focus returns to the button. */
export function NavDrawer({ open, onClose, links, activeHref, children }) {
    return (
        <Drawer open={open} onClose={onClose} title={s.menu} size="sm">
            <nav aria-label={s.mainNav} className="-mx-2 flex flex-col">
                {links.map((link) => {
                    const active = link.href === activeHref;
                    return (
                        <Link
                            key={link.href}
                            href={link.href}
                            onClick={onClose}
                            aria-current={active ? 'page' : undefined}
                            className={cx(
                                'flex min-h-11 items-center rounded-control px-3 text-body-lg font-medium',
                                colorTransition,
                                focusRing,
                                active ? 'bg-brand-soft text-brand-strong' : 'text-ink ui-hover:bg-hover',
                            )}
                        >
                            {link.label}
                        </Link>
                    );
                })}
            </nav>
            {children ? <div className="mt-4 flex flex-col gap-3 border-t border-line-subtle pt-4">{children}</div> : null}
        </Drawer>
    );
}

/** Hook for the drawer state; closes on navigation by the caller. */
export function useDrawer() {
    const [open, setOpen] = useState(false);
    return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}

/** Longest matching href among `links` for a pathname. */
export function matchActive(links, pathname) {
    const path = String(pathname || '').replace(/\/+$/, '') || '/';
    let best = null;
    for (const link of links) {
        const href = link.href;
        const hit = path === href || (href !== '/' && path.startsWith(`${href}/`));
        if (hit && (!best || href.length > best.length)) best = href;
    }
    return best;
}
