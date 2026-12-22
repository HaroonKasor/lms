'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, CircleCheck, FileText, ShieldCheck, UserRound } from 'lucide-react';
import LearnerShell from '@/components/shells/LearnerShell';
import PublicShell from '@/components/shells/PublicShell';
import SessionExpiredHost from '@/components/auth/SessionExpiredHost';
import { buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { p } from './strings';

const NAV = [
    { href: '/profile', key: 'personal', Icon: UserRound },
    { href: '/profile/security', key: 'security', Icon: ShieldCheck },
    { href: '/profile/notifications', key: 'notifications', Icon: Bell },
    { href: '/profile/data', key: 'data', Icon: FileText },
];

const ProfileContext = createContext(null);

/** { status: 'loading'|'ready'|'error', profile, error, reload, update, closed } */
export function useProfile() {
    const ctx = useContext(ProfileContext);
    if (!ctx) throw new Error('useProfile() needs <ProfileFrame>.');
    return ctx;
}

/** After "ปิดบัญชี": the session is gone, so no learner header — say what happened and what was kept. */
export function ClosedScreen() {
    return (
        <PublicShell activeHref="/">
            <div className="bg-canvas px-4 py-16 sm:py-24">
                <section aria-labelledby="closed-title" className="mx-auto flex max-w-[560px] flex-col items-center gap-4 rounded-panel border border-line bg-surface px-6 py-10 text-center">
                    <CircleCheck aria-hidden="true" size={40} strokeWidth={1.75} className="text-success" />
                    <h1 id="closed-title" className="m-0 text-h3 text-ink">{p.closedTitle}</h1>
                    <p className="m-0 text-body text-ink-2">{p.closedBody}</p>
                    <div className="flex flex-wrap justify-center gap-3 pt-2">
                        <Link href="/" className={buttonClasses({ size: 'lg', pill: true })}>{p.closedHome}</Link>
                        <Link href="/contact" className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>{p.closedContact}</Link>
                    </div>
                </section>
            </div>
        </PublicShell>
    );
}

/**
 * B9.x frame: learner header, "โปรไฟล์", the section menu (a URL per
 * section) and the content card. Loads GET /api/me/profile once for all
 * sections; sections update it after a save.
 */
export default function ProfileFrame({ user, unreadCount = 0, children }) {
    const pathname = usePathname();
    const [state, setState] = useState({ status: 'loading', profile: null, error: null });
    const [closed, setClosed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let alive = true;
        apiFetch('/api/me/profile').then((result) => {
            if (!alive) return;
            if (result.ok && result.data?.profile) setState({ status: 'ready', profile: result.data.profile, error: null });
            else setState({ status: 'error', profile: null, error: result.error?.message || null });
        });
        return () => {
            alive = false;
        };
    }, [attempt]);

    // Phones: the menu is one sideways row; keep the current section visible in it.
    const navRef = useRef(null);
    useEffect(() => {
        const active = navRef.current?.querySelector('[aria-current="page"]');
        const row = active?.closest('ul');
        if (!active || !row || row.scrollWidth <= row.clientWidth) return;
        row.scrollLeft = Math.max(0, active.offsetLeft - 8);
    }, [pathname, closed]);

    const reload = useCallback(() => {
        setState({ status: 'loading', profile: null, error: null });
        setAttempt((n) => n + 1);
    }, []);
    const update = useCallback((profile) => setState({ status: 'ready', profile, error: null }), []);
    const markClosed = useCallback(() => setClosed(true), []);

    if (closed) return <ClosedScreen />;

    return (
        <ProfileContext.Provider value={{ ...state, reload, update, markClosed }}>
            <LearnerShell user={user} unreadCount={unreadCount}>
                <div className="min-h-[calc(100dvh-68px)] bg-canvas">
                    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 pb-16 pt-8 sm:px-6 sm:pt-12 lg:px-10">
                        <h1 className="m-0 text-h2 text-ink">{p.title}</h1>
                        {/* minmax(0,1fr): on phones the sub-nav is one nowrap row that scrolls
                            sideways; without it the column would grow to the row's width and push
                            the cards off screen (clipped by the shell, so no scrollbar shows). */}
                        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
                            <nav ref={navRef} aria-label={p.nav} className="min-w-0 rounded-panel border border-line bg-surface p-2">
                                <ul className="m-0 flex list-none flex-col gap-1 p-0 max-lg:flex-row max-lg:overflow-x-auto max-lg:hide-scrollbar">
                                    {NAV.map(({ href, key, Icon }) => {
                                        const active = pathname === href;
                                        return (
                                            <li key={key} className="max-lg:shrink-0">
                                                <Link
                                                    href={href}
                                                    aria-current={active ? 'page' : undefined}
                                                    className={cx(
                                                        'relative flex items-center gap-3 whitespace-nowrap rounded-control-sm px-3 py-2.5 text-body',
                                                        active ? 'bg-brand-soft font-medium text-brand-strong' : 'text-ink-2 ui-hover:bg-hover ui-hover:text-ink',
                                                        colorTransition,
                                                        focusRing,
                                                    )}
                                                >
                                                    <Icon aria-hidden="true" size={20} className="shrink-0" />
                                                    {p.sections[key]}
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </nav>
                            <div className="flex min-w-0 flex-col gap-4">{children}</div>
                        </div>
                    </div>
                </div>
                <SessionExpiredHost />
            </LearnerShell>
        </ProfileContext.Provider>
    );
}

/** The white content card every section uses (Figma radius 16, padding 24). */
export function Card({ title, titleId, action, children, className }) {
    return (
        <section aria-labelledby={titleId} className={cx('flex flex-col gap-5 rounded-panel border border-line bg-surface p-5 sm:p-6', className)}>
            {title ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id={titleId} className="m-0 text-h4 text-ink">{title}</h2>
                    {action}
                </div>
            ) : null}
            {children}
        </section>
    );
}
