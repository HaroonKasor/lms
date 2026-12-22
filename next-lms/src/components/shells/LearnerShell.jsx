'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Menu as MenuIcon, Search } from 'lucide-react';
import { Button, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { Logo, NavDrawer, NavTab, SkipLink, UserMenu, matchActive, useDrawer } from './parts';
import { s } from './strings';

/**
 * Signed-in learner pages (Figma Learner/Header 152:8, dashboard 470:13998)
 * on the canvas grey (L7.1, B2.1, B2.2, L5.1, B1.1, B1.4, B3.1 all use it):
 * logo · หน้าหลัก / คอร์สทั้งหมด / คอร์สของฉัน / หนังสือ / ใบประกาศ · search ·
 * bell with an unread badge · account menu. Under 1024px the nav moves into a
 * drawer. `chatSlot` renders the floating AI chat button (bottom right).
 *
 * `user` is passed in by the page (server session or /api/auth/me), never
 * read from localStorage. Menu items are hidden for UX only.
 */
export default function LearnerShell({ user, unreadCount = 0, activeHref, chatSlot, children }) {
    const pathname = usePathname();
    const active = activeHref ?? matchActive(s.learnerNav, pathname);
    const drawer = useDrawer();
    const unread = Math.max(0, Number(unreadCount) || 0);

    return (
        <div className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] flex-col bg-canvas font-brand text-ink">
            <SkipLink />
            <header className="sticky top-0 z-40 border-b border-line bg-surface">
                <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:gap-10 lg:px-10">
                    <Logo href="/dashboard" />
                    <nav aria-label={s.mainNav} className="hidden h-full items-stretch gap-8 xl:flex">
                        {s.learnerNav.map((link) => (
                            <NavTab key={link.href} {...link} active={link.href === active} />
                        ))}
                    </nav>
                    <div className="flex-1" />
                    <form role="search" action="/courses" method="get" className="hidden md:block">
                        <label className="relative block">
                            <span className="sr-only">{s.search}</span>
                            <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
                            <input
                                type="search"
                                name="q"
                                maxLength={100}
                                placeholder={s.search}
                                className={cx(
                                    'h-10 w-[260px] rounded-pill border border-transparent bg-subtle pl-10 pr-4 text-body text-ink outline-none placeholder:text-ink-3',
                                    colorTransition,
                                    'ui-hover:border-line ui-focus:border-brand ui-focus:ring-1 ui-focus:ring-brand',
                                )}
                            />
                        </label>
                    </form>
                    <div className="md:hidden">
                        <Link href="/courses" aria-label={s.search} className={buttonClasses({ variant: 'ghost', iconOnly: true })}>
                            <Search aria-hidden="true" size={18} />
                        </Link>
                    </div>
                    <Link
                        href="/notifications"
                        aria-label={unread ? s.notificationsUnread(unread) : s.notifications}
                        className={cx('relative inline-flex size-10 shrink-0 items-center justify-center rounded-pill text-ink-icon', colorTransition, focusRing, 'ui-hover:bg-hover')}
                    >
                        <Bell aria-hidden="true" size={20} />
                        {unread ? (
                            <span aria-hidden="true" className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-danger px-1 text-[10px] font-semibold leading-none text-on-brand tabular-nums">
                                {unread > 99 ? '99+' : unread}
                            </span>
                        ) : null}
                    </Link>
                    {user ? <UserMenu user={user} /> : null}
                    <Button variant="ghost" icon={MenuIcon} aria-label={s.openMenu} aria-expanded={drawer.open} onClick={drawer.show} className="xl:hidden" />
                </div>
            </header>

            <main id="main" tabIndex={-1} className="flex-1 outline-none">
                {children}
            </main>

            {chatSlot ? <div className="lift-over-cookie-bar fixed bottom-6 right-6 z-30 max-sm:bottom-4 max-sm:right-4">{chatSlot}</div> : null}

            <NavDrawer open={drawer.open} onClose={drawer.hide} links={s.learnerNav} activeHref={active}>
                <form role="search" action="/courses" method="get">
                    <label className="relative block">
                        <span className="sr-only">{s.search}</span>
                        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
                        <input
                            type="search"
                            name="q"
                            maxLength={100}
                            placeholder={s.search}
                            className="h-11 w-full rounded-pill border border-line-input bg-surface pl-10 pr-4 text-body text-ink outline-none placeholder:text-ink-3 focus:border-brand focus:ring-1 focus:ring-brand"
                        />
                    </label>
                </form>
            </NavDrawer>
        </div>
    );
}
