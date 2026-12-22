'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, ChevronDown, ExternalLink, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button, Drawer, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { activeHrefFor, adminNav, filterNavForRole, groupKeyFor, navRoleOf } from './adminNav';
import { Logo, SkipLink, UserMenu } from './parts';
import { s } from './strings';

/**
 * Admin / instructor pages (Figma Admin v2/Shell 529:19846, TopBar 529:19805,
 * Sidebar 529:19555, NavItem 526:19528):
 * full-width 64px top bar (brand · ดูหน้าผู้เรียน · bell · profile pill),
 * a floating sidebar card (248px, radius 20) and the content column, inside
 * one centred frame whose side inset grows with the screen (16 → 48px), so the
 * card never sits against the window edge.
 *
 * - The nav comes from adminNav.js and is filtered by the user's role
 *   (UX only; the proxy and API enforce access).
 * - Groups are disclosure buttons (WAI-ARIA APG "Disclosure"): Enter / Space
 *   toggle, aria-expanded + aria-controls. Several may be open at once. The
 *   group holding the current page is always open when a page loads; the
 *   others keep the open state the user left them in (per user, per browser).
 * - ≥1024px: sidebar shown, collapsible to an icon rail (remembered per
 *   browser as a convenience). <1024px: the nav opens in a drawer.
 * - Slots: `title`, `breadcrumb` (above the title), `actions` (right of it).
 */

/* Small localStorage-backed stores (blocked storage → defaults, never throws). */
function storageStore(key) {
    const listeners = new Set();
    // Only used when storage refuses a write, so a blocked storage still works for this page view.
    let memory;
    const read = () => {
        if (memory !== undefined) return memory;
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    };
    const write = (value) => {
        try {
            window.localStorage.setItem(key, value);
            memory = undefined;
        } catch {
            memory = value;
        }
        listeners.forEach((cb) => cb());
    };
    const subscribe = (cb) => {
        listeners.add(cb);
        const onStorage = (event) => {
            if (event.key !== key) return;
            memory = undefined; // another tab changed it: read the shared value again
            cb();
        };
        window.addEventListener('storage', onStorage);
        return () => {
            listeners.delete(cb);
            window.removeEventListener('storage', onStorage);
        };
    };
    return { read, write, subscribe };
}

const railStore = storageStore('gsu.admin.rail');
const groupStores = new Map();
/** Open groups are remembered per signed-in user ("gsu.admin.nav.<id>"). */
const groupStoreFor = (userId) => {
    const key = `gsu.admin.nav.${userId ?? 'anon'}`;
    if (!groupStores.has(key)) groupStores.set(key, storageStore(key));
    return groupStores.get(key);
};
const parseOpen = (raw) => {
    try {
        const list = JSON.parse(raw || '[]');
        return new Set(Array.isArray(list) ? list.filter((k) => typeof k === 'string').slice(0, 50) : []);
    } catch {
        return new Set();
    }
};

export default function AdminShell({ user, activeHref, title, breadcrumb, actions, unreadCount = 0, children }) {
    const pathname = usePathname();
    const role = navRoleOf(user);
    const nav = filterNavForRole(adminNav, role);
    const active = activeHref ?? activeHrefFor(nav, pathname);
    const rail = useSyncExternalStore(railStore.subscribe, () => railStore.read() === '1', () => false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const groups = useNavGroups(user?.id, groupKeyFor(nav, active));

    return (
        <div data-shell="admin" data-rail={rail ? '' : undefined} className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] flex-col bg-canvas font-brand text-ink">
            <SkipLink />
            <header className="sticky top-0 z-40 border-b border-line bg-surface">
                <div className="mx-auto flex h-16 w-full max-w-[1760px] items-center gap-2 px-3 sm:px-6 lg:px-8 xl:px-12">
                    <Button variant="ghost" icon={MenuIcon} aria-label={s.openMenu} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)} className="lg:hidden" />
                    <Logo href="/admin-dashboard" size={28} />
                    <div className="flex-1" />
                    <div className="hidden md:block">
                        <Link href="/dashboard" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                            <ExternalLink aria-hidden="true" size={16} />
                            {s.learnerView}
                        </Link>
                    </div>
                    <Link
                        href="/notifications"
                        aria-label={unreadCount ? s.notificationsUnread(unreadCount) : s.notifications}
                        className={cx(buttonClasses({ variant: 'ghost', iconOnly: true }), 'relative')}
                    >
                        <Bell aria-hidden="true" size={18} />
                        {unreadCount ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-pill bg-danger" /> : null}
                    </Link>
                    <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-line sm:block" />
                    {user ? <UserMenu user={user} variant="pill" /> : null}
                </div>
            </header>

            <div className="mx-auto flex w-full max-w-[1760px] flex-1 gap-8 px-4 py-6 sm:px-6 lg:px-8 xl:px-12">
                <aside
                    className={cx(
                        'sticky top-[88px] hidden max-h-[calc(100dvh-112px)] shrink-0 flex-col self-start overflow-y-auto rounded-card border border-line bg-surface shadow-elev-xs lg:flex',
                        rail ? 'w-[76px] px-2.5 py-3' : 'w-[248px] px-3 pb-4 pt-3',
                    )}
                >
                    <AdminNavList nav={nav} active={active} rail={rail} groups={groups} idPrefix="side" />
                    <span aria-hidden="true" className="my-2 h-px shrink-0 bg-line-subtle" />
                    <button
                        type="button"
                        onClick={() => railStore.write(rail ? '0' : '1')}
                        aria-pressed={rail}
                        className={cx(
                            'inline-flex min-h-9 cursor-pointer items-center gap-2.5 rounded-control-sm px-3 text-body-sm text-ink-3',
                            colorTransition,
                            focusRing,
                            'ui-hover:bg-hover ui-hover:text-ink',
                            rail && 'justify-center px-0',
                        )}
                    >
                        {rail ? <PanelLeftOpen aria-hidden="true" size={18} /> : <PanelLeftClose aria-hidden="true" size={18} />}
                        <span className={rail ? 'sr-only' : undefined}>{rail ? s.expandSidebar : s.collapseSidebar}</span>
                    </button>
                </aside>

                <main id="main" tabIndex={-1} className="mx-auto flex w-full min-w-0 max-w-[1120px] flex-1 flex-col gap-5 outline-none">
                    {breadcrumb || title || actions ? (
                        <div className="flex flex-col gap-2">
                            {breadcrumb}
                            {title || actions ? (
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    {title ? <h1 className="m-0 text-h2 text-ink lg:text-[1.75rem] lg:leading-9">{title}</h1> : <span />}
                                    {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {children}
                </main>
            </div>

            <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title={s.menu} size="sm">
                <AdminNavList nav={nav} active={active} groups={groups} idPrefix="drawer" onNavigate={() => setDrawerOpen(false)} />
            </Drawer>
        </div>
    );
}

/**
 * Which groups are open: the stored set for this user, plus the group of the
 * current page (open on every page load until the user closes it here).
 */
export function useNavGroups(userId, activeGroup) {
    const store = groupStoreFor(userId);
    const raw = useSyncExternalStore(store.subscribe, store.read, () => null);
    const stored = useMemo(() => parseOpen(raw), [raw]);
    // The page's own group, if the user closed it on this page (a new page opens its group again).
    const [closedGroup, setClosedGroup] = useState(null);
    const isOpen = (key) => (key === activeGroup ? closedGroup !== activeGroup : stored.has(key));
    const toggle = (key) => {
        const next = !isOpen(key);
        if (key === activeGroup) setClosedGroup(next ? null : key);
        const set = new Set(stored);
        if (next) set.add(key);
        else set.delete(key);
        store.write(JSON.stringify([...set]));
    };
    return { isOpen, toggle };
}

/** The nav list; shared by the sidebar, the rail and the drawer. */
export function AdminNavList({ nav, active, rail = false, groups, idPrefix = 'nav', onNavigate }) {
    const fallback = useNavGroups(undefined, groupKeyFor(nav, active));
    const state = groups || fallback;
    return (
        <nav aria-label={s.adminNav}>
            <ul className="m-0 flex list-none flex-col p-0">
                {nav.map((entry, index) => (
                    <li key={entry.key} className={cx(index > 0 && 'mt-1 border-t border-line-subtle pt-1')}>
                        {entry.children ? (
                            <NavGroup item={entry} active={active} rail={rail} open={state.isOpen(entry.key)} onToggle={() => state.toggle(entry.key)} panelId={`${idPrefix}-group-${entry.key}`} onNavigate={onNavigate} />
                        ) : (
                            <NavLink item={entry} active={entry.href === active} rail={rail} onNavigate={onNavigate} />
                        )}
                    </li>
                ))}
            </ul>
        </nav>
    );
}

function NavLink({ item, active, rail, sub = false, onNavigate }) {
    const Icon = item.icon;
    return (
        <Link
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            title={rail ? item.label : undefined}
            className={cx(
                'flex items-center gap-2.5 rounded-control-sm text-body font-medium',
                sub ? 'min-h-9 max-lg:min-h-11' : 'min-h-10 max-lg:min-h-11',
                colorTransition,
                focusRing,
                rail ? 'justify-center px-0' : sub ? 'pl-10 pr-3' : 'px-3',
                active
                    ? sub
                        ? 'bg-brand-soft text-brand-strong'
                        : 'bg-brand text-on-brand shadow-[0_2px_8px_-2px_var(--color-brand-line)]'
                    : 'text-ink-2 ui-hover:bg-hover ui-hover:text-ink',
            )}
        >
            {Icon ? <Icon aria-hidden="true" size={18} className="shrink-0" /> : null}
            <span className={cx('min-w-0 flex-1', sub ? 'py-1.5 leading-snug' : 'truncate', rail && 'sr-only')}>{item.label}</span>
        </Link>
    );
}

function NavGroup({ item, active, rail, open, onToggle, panelId, onNavigate }) {
    const containsActive = item.children.some((child) => child.href === active);
    const Icon = item.icon;

    if (rail) {
        // On the icon rail a group links to its first page; the full list is in the expanded sidebar.
        return <NavLink item={{ ...item, href: item.children[0].href }} active={containsActive} rail onNavigate={onNavigate} />;
    }

    return (
        <>
            <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={onToggle}
                className={cx(
                    'flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-control-sm px-3 text-left text-body font-medium max-lg:min-h-11',
                    colorTransition,
                    focusRing,
                    containsActive ? 'text-ink' : 'text-ink-2',
                    'ui-hover:bg-hover ui-hover:text-ink',
                )}
            >
                <Icon aria-hidden="true" size={18} className={cx('shrink-0', containsActive && 'text-brand')} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {containsActive && !open ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-pill bg-brand" /> : null}
                <ChevronDown
                    aria-hidden="true"
                    size={16}
                    className={cx('shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-180')}
                />
            </button>
            <ul id={panelId} hidden={!open} className="m-0 flex list-none flex-col gap-0.5 p-0 pb-1 pt-0.5">
                {item.children.map((child) => (
                    <li key={child.key}>
                        <NavLink item={child} sub active={child.href === active} onNavigate={onNavigate} />
                    </li>
                ))}
            </ul>
        </>
    );
}
