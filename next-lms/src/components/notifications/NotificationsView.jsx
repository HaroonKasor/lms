'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Bell, Check, CircleCheck, Gift, Hourglass, Search } from 'lucide-react';
import { Button, EmptyState, ErrorState, Tab, TabList, TabPanel, Tabs, useToast } from '@/components/ui';
import { THAI_MONTHS_SHORT } from '@/components/ui/format';
import Skeleton from '@/components/ui/Skeleton';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { safeNextPath } from '@/components/auth/safeNext';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { n } from './strings';

export const PAGE_SIZE = 20;

/** Type / severity → icon and tint (colour is never the only cue: the title says what happened). */
export function notificationIcon(item) {
    const type = String(item?.type || '').toUpperCase();
    if (type.includes('CERT')) return { Icon: Award, tone: 'bg-success-soft text-success' };
    if (type.includes('APPROV') || type.includes('ENROLL_OK')) return { Icon: CircleCheck, tone: 'bg-success-soft text-success' };
    if (type.includes('EXPIR') || type.includes('REMIND') || type.includes('DEADLINE') || type.includes('PENDING') || item?.severity === 'warning') {
        return { Icon: Hourglass, tone: 'bg-warn-soft text-warn-icon' };
    }
    if (type.includes('NEW') || type.includes('ANNOUNCE')) return { Icon: Gift, tone: 'bg-brand-soft text-brand' };
    return { Icon: Bell, tone: 'bg-brand-soft text-brand' };
}

/** "2 ชม. ก่อน", "เมื่อวาน", "3 วันก่อน", then "18 ต.ค.". */
export function relativeTime(iso, now = Date.now()) {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return '';
    const minutes = Math.floor((now - t) / 60000);
    if (minutes < 1) return n.justNow;
    if (minutes < 60) return n.minutesAgo(minutes);
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return n.hoursAgo(hours);
    const days = Math.floor(hours / 24);
    if (days === 1) return n.yesterday;
    if (days < 14) return n.daysAgo(days);
    const d = new Date(t);
    return `${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]}`;
}

/** Only same-site paths from the payload become links. */
export function actionHref(item) {
    return safeNextPath(String(item?.actionUrl || '')) || null;
}

/** L4.1 / L4.2 / L4.3: list with "ทั้งหมด / ยังไม่อ่าน", mark read on open, mark all read. */
export default function NotificationsView({ fetcher = apiFetch }) {
    const toast = useToast();
    const [tab, setTab] = useState('all');
    const [state, setState] = useState({ status: 'loading', items: [], total: 0, unread: 0, page: 1 });
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let alive = true;
        const filter = tab === 'unread' ? '&filter=UNREAD' : '';
        fetcher(`/api/notifications?limit=${PAGE_SIZE}&page=1${filter}`).then((result) => {
            if (!alive) return;
            if (result.ok) setState({ status: 'ready', items: result.data.items || [], total: Number(result.data.totalCount) || 0, unread: Number(result.data.unreadCount) || 0, page: 1 });
            else setState((s) => ({ ...s, status: 'error', error: result.error?.message }));
        });
        return () => {
            alive = false;
        };
    }, [fetcher, tab, attempt]);

    const reload = () => {
        setState((s) => ({ ...s, status: 'loading' }));
        setAttempt((x) => x + 1);
    };
    const changeTab = (next) => {
        setState((s) => ({ ...s, status: 'loading' }));
        setTab(next);
    };

    const loadMore = async () => {
        setBusy(true);
        const page = state.page + 1;
        const filter = tab === 'unread' ? '&filter=UNREAD' : '';
        const result = await fetcher(`/api/notifications?limit=${PAGE_SIZE}&page=${page}${filter}`);
        setBusy(false);
        if (result.ok) setState((s) => ({ ...s, items: [...s.items, ...(result.data.items || [])], page }));
        else toast.error(result.error?.message || n.error);
    };

    const markRead = (item) => {
        if (item.readAt) return;
        setState((s) => ({ ...s, unread: Math.max(0, s.unread - 1), items: s.items.map((x) => (x.id === item.id ? { ...x, readAt: new Date().toISOString() } : x)) }));
        fetcher('/api/notifications', { method: 'PATCH', body: { action: 'MARK_READ', notificationId: item.id } });
    };

    const markAll = async () => {
        setBusy(true);
        const result = await fetcher('/api/notifications', { method: 'PATCH', body: { action: 'MARK_ALL_READ' } });
        setBusy(false);
        if (!result.ok) {
            toast.error(n.markFailed);
            return;
        }
        toast.success(n.markedAll);
        const now = new Date().toISOString();
        setState((s) => ({ ...s, unread: 0, items: tab === 'unread' ? [] : s.items.map((x) => ({ ...x, readAt: x.readAt || now })), total: tab === 'unread' ? 0 : s.total }));
    };

    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className={CONTAINER}>
            <div className="mx-auto flex w-full max-w-[768px] flex-col gap-5 pb-16 pt-6 sm:pb-[88px] sm:pt-10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="m-0 text-h2 text-ink">{n.title}</h1>
                    <Button variant="secondary" pill leadingIcon={Check} onClick={markAll} disabled={busy || state.status !== 'ready' || state.unread === 0}>
                        {n.markAll}
                    </Button>
                </div>
                <Tabs value={tab} onValueChange={changeTab} label={n.tabsLabel}>
                    <TabList>
                        <Tab value="all">{n.all}</Tab>
                        <Tab value="unread" className="gap-2">
                            {n.unread}
                            {state.unread ? (
                                <span aria-label={n.unreadCount(state.unread)} className="inline-flex min-w-5 justify-center rounded-pill bg-brand px-1.5 text-caption font-semibold text-on-brand tabular-nums">
                                    {state.unread}
                                </span>
                            ) : null}
                        </Tab>
                    </TabList>
                    <TabPanel value={tab} className="pt-5">
                        {state.status === 'loading' ? (
                            <ListSkeleton />
                        ) : state.status === 'error' ? (
                            <ErrorState title={n.error} message={state.error} onRetry={reload} retryLabel={n.retry} />
                        ) : state.items.length === 0 ? (
                            <EmptyState
                                icon={tab === 'unread' ? Bell : Search}
                                title={tab === 'unread' ? n.emptyUnread : n.emptyAll}
                                className="rounded-panel border border-line bg-surface py-14"
                            />
                        ) : (
                            <div className="flex flex-col gap-4">
                                <ul className="m-0 list-none overflow-hidden rounded-panel border border-line bg-surface p-0">
                                    {state.items.map((item) => (
                                        <Row key={item.id} item={item} onOpen={() => markRead(item)} />
                                    ))}
                                </ul>
                                {state.items.length < state.total ? (
                                    <Button variant="secondary" pill onClick={loadMore} loading={busy} className="self-center">
                                        {n.loadMore}
                                    </Button>
                                ) : null}
                            </div>
                        )}
                    </TabPanel>
                </Tabs>
            </div>
            </div>
        </div>
    );
}

function Row({ item, onOpen }) {
    const { Icon, tone } = notificationIcon(item);
    const unread = !item.readAt;
    const href = actionHref(item);
    const body = (
        <>
            <span aria-hidden="true" className={cx('inline-flex size-9 shrink-0 items-center justify-center rounded-pill', tone)}>
                <Icon size={18} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="break-words text-body font-semibold text-ink">{item.title}</span>
                {item.message ? <span className="break-words text-body-sm text-ink-2">{item.message}</span> : null}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-2">
                <time dateTime={item.createdAt || undefined} className="text-caption text-ink-3">
                    {relativeTime(item.createdAt)}
                </time>
                {unread ? (
                    <span className="inline-flex size-2 rounded-pill bg-brand">
                        <span className="sr-only">{n.unreadDot}</span>
                    </span>
                ) : null}
            </span>
        </>
    );
    const rowClass = cx(
        'flex w-full items-start gap-3 px-4 py-4 text-left sm:px-5',
        colorTransition,
        focusRing,
        unread ? 'bg-brand-soft/60 ui-hover:bg-brand-soft' : 'bg-surface ui-hover:bg-hover',
    );
    return (
        <li className="border-b border-line-subtle last:border-b-0">
            {href ? (
                <Link href={href} onClick={onOpen} className={rowClass}>
                    {body}
                </Link>
            ) : (
                <button type="button" onClick={onOpen} className={cx(rowClass, unread ? 'cursor-pointer' : 'cursor-default')}>
                    {body}
                </button>
            )}
        </li>
    );
}

function ListSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={n.loading} className="overflow-hidden rounded-panel border border-line bg-surface">
            {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 border-b border-line-subtle px-5 py-4 last:border-b-0">
                    <Skeleton width={36} height={36} rounded="rounded-pill" className="shrink-0" />
                    <div className="flex flex-1 flex-col gap-2">
                        <Skeleton width="60%" height={12} />
                        <Skeleton width="40%" height={10} />
                    </div>
                    <Skeleton width={56} height={10} />
                </div>
            ))}
        </div>
    );
}
