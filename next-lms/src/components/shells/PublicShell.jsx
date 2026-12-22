'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu as MenuIcon, Search } from 'lucide-react';
import { Button, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { Logo, NavDrawer, NavTab, SkipLink, UserMenu, matchActive, useDrawer } from './parts';
import { s } from './strings';

/**
 * Logged-out / public pages (Figma Learner/PublicHeader 200:2199 and
 * Learner/PublicFooter 244:7343, landing 402:11179).
 *
 * `user` comes from the server (or /api/auth/me); when present the actions
 * become the account menu. Showing it is UX only — never an access check.
 * `onCookieSettings` wires the footer "ตั้งค่าคุกกี้" button to the consent UI;
 * without it the button sends a `gsu:cookie-settings` window event.
 */
export default function PublicShell({ user = null, activeHref, onCookieSettings, hideNav = false, children }) {
    const pathname = usePathname();
    const active = activeHref ?? matchActive(s.publicNav, pathname);
    const drawer = useDrawer();

    return (
        <div className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] flex-col bg-surface font-brand text-ink">
            <SkipLink />
            <header className="sticky top-0 z-40 border-b border-line bg-surface">
                <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center gap-6 px-4 sm:px-6 lg:gap-10 lg:px-10">
                    <Logo tagline />
                    {hideNav ? null : (
                        <>
                            <nav aria-label={s.mainNav} className="hidden h-full items-stretch gap-8 lg:flex">
                                {s.publicNav.map((link) => (
                                    <NavTab key={link.href} {...link} active={link.href === active} />
                                ))}
                            </nav>
                            <div className="flex-1" />
                            <div className="hidden sm:block">
                                <Link href="/courses" aria-label={s.search} className={buttonClasses({ variant: 'ghost', iconOnly: true, size: 'md' })}>
                                    <Search aria-hidden="true" size={18} />
                                </Link>
                            </div>
                            {user ? (
                                <UserMenu user={user} />
                            ) : (
                                <div className="hidden items-center gap-3 sm:flex">
                                    <Link href="/login" className={cx(buttonClasses({ variant: 'ghost', size: 'lg', pill: true }), 'text-brand-strong')}>
                                        {s.login}
                                    </Link>
                                    <Link href="/register" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                                        {s.register}
                                    </Link>
                                </div>
                            )}
                            <Button variant="ghost" icon={MenuIcon} aria-label={s.openMenu} aria-expanded={drawer.open} onClick={drawer.show} className="lg:hidden" />
                        </>
                    )}
                </div>
            </header>

            <main id="main" tabIndex={-1} className="flex-1 outline-none">
                {children}
            </main>

            <PublicFooter onCookieSettings={onCookieSettings} />

            {hideNav ? null : (
                <NavDrawer open={drawer.open} onClose={drawer.hide} links={[...s.publicNav, { href: '/courses?q=', label: s.search }]} activeHref={active}>
                    {user ? null : (
                        <>
                            <Link href="/register" onClick={drawer.hide} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, block: true })}>
                                {s.register}
                            </Link>
                            <Link href="/login" onClick={drawer.hide} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true, block: true })}>
                                {s.login}
                            </Link>
                        </>
                    )}
                </NavDrawer>
            )}
        </div>
    );
}

export function PublicFooter({ onCookieSettings }) {
    const linkClass = cx('w-fit rounded-tag text-body text-ink-2', colorTransition, focusRing, 'ui-hover:text-brand-strong');
    const smallLink = cx('w-fit cursor-pointer rounded-tag text-caption text-ink-2', colorTransition, focusRing, 'ui-hover:text-brand-strong');
    const openCookies = () => {
        if (onCookieSettings) onCookieSettings();
        else window.dispatchEvent(new CustomEvent('gsu:cookie-settings'));
    };
    return (
        <footer className="border-t border-line bg-subtle">
            <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 pb-8 pt-12 sm:px-10 xl:px-[120px]">
                <div className="flex flex-col gap-8 sm:flex-row sm:gap-16">
                    <Logo tagline className="self-start" />
                    <div className="hidden flex-1 sm:block" />
                    <div className="grid grid-cols-2 gap-8 sm:flex sm:gap-16">
                        <nav aria-label={s.footerLearn} className="flex flex-col gap-2.5">
                            <h2 className="m-0 text-body font-medium text-ink">{s.footerLearn}</h2>
                            {s.footerLearnLinks.map((l) => (
                                <Link key={l.href} href={l.href} className={linkClass}>
                                    {l.label}
                                </Link>
                            ))}
                        </nav>
                        <nav aria-label={s.footerHelp} className="flex flex-col gap-2.5">
                            <h2 className="m-0 text-body font-medium text-ink">{s.footerHelp}</h2>
                            {s.footerHelpLinks.map((l) => (
                                <Link key={l.href} href={l.href} className={linkClass}>
                                    {l.label}
                                </Link>
                            ))}
                        </nav>
                    </div>
                </div>
                <p className="m-0 flex flex-wrap gap-1.5 text-body-sm font-medium text-ink-2">
                    {s.orgPrompt}
                    <Link href="/contact?topic=organization" className={cx('rounded-tag text-brand-strong', focusRing, 'ui-hover:text-ink')}>
                        {s.contact}
                    </Link>
                </p>
                <div className="h-px bg-line" />
                <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:gap-6">
                    <p className="m-0 text-caption text-ink-3">{s.copyright(new Date().getFullYear() + 543)}</p>
                    <div className="hidden flex-1 sm:block" />
                    <div className="flex flex-wrap gap-x-6 gap-y-2">
                        <Link href="/privacy" className={smallLink}>
                            {s.privacy}
                        </Link>
                        <Link href="/terms" className={smallLink}>
                            {s.terms}
                        </Link>
                        <button type="button" onClick={openCookies} className={smallLink}>
                            {s.cookieSettings}
                        </button>
                        <Link href="/contact" className={smallLink}>
                            {s.contact}
                        </Link>
                    </div>
                </div>
            </div>
        </footer>
    );
}
