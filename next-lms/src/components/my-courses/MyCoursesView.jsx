'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, BookOpen, CircleX, Hourglass, TriangleAlert } from 'lucide-react';
import { Button, ConfirmDialog, EmptyState, ErrorState, Pagination, Select, Tab, TabList, TabPanel, Tabs, buttonClasses, cx, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import CourseRow from './CourseRow';
import { cancelFailure } from './cancel';
import { PAGE_SIZE, SORTS, TABS, countByTab, sortRows } from './rows';
import { m } from './strings';

export const CONTAINER = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10 xl:px-[120px]';

const EMPTY = {
    learning: { icon: BookOpen, action: { href: '/courses', label: m.browseCourses, variant: 'primary' } },
    completed: { icon: Award, action: { tab: 'learning', label: m.goLearning, variant: 'primary' } },
    pending: { icon: Hourglass, action: { href: '/courses', label: m.browseCourses, variant: 'secondary' } },
    cancelled: { icon: CircleX, action: { href: '/courses', label: m.browseCourses, variant: 'secondary' } },
};

/** Keep ?tab= / ?sort= in the address bar without a server round trip. */
function writeQuery(tab, sort) {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('tab', tab);
    if (sort === SORTS[0]) params.delete('sort');
    else params.set('sort', sort);
    params.delete('page');
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
}

function TabLabel({ tab, count, selected }) {
    return (
        <span className="inline-flex items-center gap-2">
            {m.tabs[tab]}
            <span
                className={cx(
                    'inline-flex min-w-6 items-center justify-center rounded-pill px-2.5 py-[3px] text-caption font-medium tabular-nums',
                    selected ? 'bg-brand-soft text-brand-strong' : 'bg-muted text-ink-2',
                )}
            >
                <span className="sr-only">(</span>
                {count}
                <span className="sr-only">)</span>
            </span>
        </span>
    );
}

/**
 * B2.2 my courses (Figma 475:14889 / 475:15049 / 475:15231 / 475:15394,
 * empty states 475:15476–15706, cancel confirm 412:12961).
 *
 * The server renders the list for the tab in the URL; switching tab, sort or
 * page happens here. Cancel / withdraw: ConfirmDialog → POST cancel → toast
 * → the row moves to "ยกเลิกแล้ว" at once, then the server data is refreshed.
 */
export default function MyCoursesView({ rows: initialRows, initialTab, initialSort, now, loadError = false }) {
    const router = useRouter();
    const toast = useToast();
    const [rows, setRows] = useState(initialRows || []);
    const [tab, setTab] = useState(initialTab);
    const [sort, setSort] = useState(initialSort);
    const [page, setPage] = useState(1);
    const [target, setTarget] = useState(null);
    const [pending, setPending] = useState(false);
    const busy = useRef(false);

    // The server copy wins after router.refresh() delivers new rows.
    const [seen, setSeen] = useState(initialRows);
    if (initialRows !== seen) {
        setSeen(initialRows);
        setRows(initialRows || []);
    }

    const counts = useMemo(() => countByTab(rows), [rows]);
    const visible = useMemo(() => sortRows(rows.filter((row) => row.tab === tab), sort), [rows, tab, sort]);
    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const currentPage = Math.min(page, pageCount);
    const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    const sortOptions = SORTS.map((value) => ({ value, label: m.sorts[value] }));

    const changeTab = (next) => {
        setTab(next);
        setPage(1);
        writeQuery(next, sort);
    };
    const changeSort = (next) => {
        if (!SORTS.includes(next)) return;
        setSort(next);
        setPage(1);
        writeQuery(tab, next);
    };

    const confirmCancel = async () => {
        if (busy.current || !target) return;
        busy.current = true;
        setPending(true);
        const row = target;
        const withdrawing = row.tab === 'pending';
        try {
            const result = await apiFetch(`/api/enrollments/${Number(row.id)}/cancel`, { method: 'POST' });
            setTarget(null);
            if (result.ok) {
                setRows((list) => list.map((item) => (item.id === row.id ? { ...item, tab: 'cancelled', status: 'CANCELLED', progress: 0, lastActivityAt: null } : item)));
                toast.success(withdrawing ? m.toastWithdrawn : m.toastCancelled);
                router.refresh();
                return;
            }
            const failure = cancelFailure(result);
            toast.error(failure.message);
            if (failure.refresh) router.refresh();
        } finally {
            busy.current = false;
            setPending(false);
        }
    };

    const withdrawing = target?.tab === 'pending';
    const { done = 0, total = 0 } = target?.lessons || {};

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-8 sm:pb-[88px] sm:pt-10')}>
            <h1 className="m-0 text-h1 text-ink">{m.pageTitle}</h1>

            {loadError ? (
                <div className="rounded-control border border-line bg-surface">
                    <ErrorState title={m.loadError} message={m.loadErrorMessage} onRetry={() => router.refresh()} retryLabel={m.retry} />
                </div>
            ) : (
                <Tabs value={tab} onValueChange={changeTab} label={m.tabsLabel} className="flex flex-col gap-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
                        <TabList className="min-w-0 flex-1 gap-2 sm:gap-6">
                            {TABS.map((key) => (
                                <Tab key={key} value={key} className="px-1 sm:px-0">
                                    <TabLabel tab={key} count={counts[key] || 0} selected={key === tab} />
                                </Tab>
                            ))}
                        </TabList>
                        <Select
                            aria-label={m.sortLabel}
                            prefix={m.sortPrefix}
                            options={sortOptions}
                            value={sort}
                            onChange={changeSort}
                            className="w-full lg:w-auto lg:min-w-[220px]"
                        />
                    </div>

                    <TabPanel value={tab} className="overflow-hidden rounded-control border border-line bg-surface">
                        {pageRows.length ? (
                            <ul className="m-0 list-none p-0">
                                {pageRows.map((row) => (
                                    <CourseRow key={row.id} row={row} now={now} onCancel={setTarget} />
                                ))}
                            </ul>
                        ) : (
                            <EmptyState
                                title={m.empty[tab]}
                                icon={EMPTY[tab].icon}
                                className="py-14"
                                action={
                                    EMPTY[tab].action.tab ? (
                                        <Button variant={EMPTY[tab].action.variant} pill onClick={() => changeTab(EMPTY[tab].action.tab)}>
                                            {EMPTY[tab].action.label}
                                        </Button>
                                    ) : (
                                        <Link href={EMPTY[tab].action.href} className={buttonClasses({ variant: EMPTY[tab].action.variant, pill: true })}>
                                            {EMPTY[tab].action.label}
                                        </Link>
                                    )
                                }
                            />
                        )}
                    </TabPanel>

                    {visible.length > PAGE_SIZE ? (
                        <Pagination page={currentPage} pageSize={PAGE_SIZE} total={visible.length} onPageChange={setPage} unit={m.countLabel('').trim()} />
                    ) : null}
                </Tabs>
            )}

            <ConfirmDialog
                open={Boolean(target)}
                onCancel={() => !pending && setTarget(null)}
                onConfirm={confirmCancel}
                loading={pending}
                tone="danger"
                icon={TriangleAlert}
                title={withdrawing ? m.confirmWithdrawTitle : m.confirmCancelTitle}
                details={target ? [
                    { label: m.detailCourse, value: target.title },
                    ...(target.round?.name ? [{ label: m.detailRound, value: target.round.name }] : []),
                    ...(withdrawing ? [] : [{ label: m.detailProgress, value: m.progressValue(done, total, target.progress) }]),
                    ...(target.certificate ? [{ label: m.detailCertificate, value: m.certificateStays }] : []),
                ] : []}
                warning={withdrawing ? m.withdrawWarning : m.cancelWarning}
                warningTone="danger"
                size="md"
                cancelLabel={m.keepEnrolment}
                confirmLabel={withdrawing ? m.confirmWithdraw : m.confirmCancel}
            />
        </div>
    );
}
