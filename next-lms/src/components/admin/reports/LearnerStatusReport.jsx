'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { CircleCheck, CircleDot, CircleX, Hourglass, Pause, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Avatar, DataTable, DateRangePicker, Input, Pagination, ProgressBar, Select, StatusPill, formatThaiDate } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getReport, qs } from './api';
import { ExportButton, FilterBar, fmt, pct, useServerData, useUrlQuery } from './parts';
import { parseReportQuery, reportParams } from './query';
import { r } from './strings';
import { useFilterOptions } from './useOptions';

const NAME = 'learner-status';
const PAGE_SIZE = 20;
export const STATUSES = ['NOT_STARTED', 'LEARNING', 'SUSPENDED', 'COMPLETED', 'REJECTED'];
const META = {
    NOT_STARTED: { tone: 'neutral', icon: CircleDot, bar: 'bg-line-strong', dot: 'bg-line-strong' },
    LEARNING: { tone: 'info', icon: Hourglass, bar: 'bg-brand', dot: 'bg-brand' },
    SUSPENDED: { tone: 'warning', icon: Pause, bar: 'bg-warn', dot: 'bg-warn' },
    COMPLETED: { tone: 'success', icon: CircleCheck, bar: 'bg-success', dot: 'bg-success' },
    REJECTED: { tone: 'danger', icon: CircleX, bar: 'bg-danger', dot: 'bg-danger' },
};

/**
 * R1.1 learner status (Figma 317:19085; states S2.1–S2.3). Server-paged
 * /api/admin/reports/learner-status; the status summary is five totals from
 * the same report (status filter, pageSize 1). Admins also get e-mails
 * (includeEmail=1); instructors never do — the API decides either way.
 */
export default function LearnerStatusReport({ user, initial }) {
    const admin = String(user?.role || '').toLowerCase() === 'admin';
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, reportParams);
    const [searchText, setSearchText] = useState(initial.q);
    const { courses, groups } = useFilterOptions({ admin });
    const filters = useMemo(() => reportParams({ ...query, page: 1, sort: '' }), [query]);
    const params = { ...reportParams(query), pageSize: PAGE_SIZE, ...(admin ? { includeEmail: 1 } : {}) };
    const listKey = JSON.stringify(params);
    const list = useServerData(() => getReport(NAME, params), { key: listKey, check });
    const summaryKey = JSON.stringify({ ...filters, status: '' });
    const summary = useServerData(
        () =>
            Promise.all(STATUSES.map((status) => getReport(NAME, { ...filters, status: status.toLowerCase(), page: 1, pageSize: 1 }))).then((results) => {
                const failed = results.find((res) => !res.ok);
                return failed || { ok: true, status: 200, data: Object.fromEntries(STATUSES.map((s, i) => [s, Number(results[i].data?.total) || 0])) };
            }),
        { key: summaryKey, check },
    );

    const commitSearch = useCallback((text) => update({ q: text.trim().slice(0, 120) }), [update]);
    const filtered = Boolean(query.q || query.courseId || query.groupId || query.status || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery({ ...parseReportQuery({}), page: 1 });
    };

    const counts = summary.data || {};
    const total = STATUSES.reduce((n, s) => n + (counts[s] || 0), 0);
    const items = Array.isArray(list.data?.items) ? list.data.items : [];

    const columns = [
        {
            key: 'learner',
            header: r.colLearner,
            role: 'primary',
            width: '26%',
            cell: (row) => (
                <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={row.learnerName} size="sm" />
                    <div className="flex min-w-0 flex-col">
                        {admin ? (
                            <Link href={`/admin-dashboard/manage-user/users/${encodeURIComponent(row.learnerId)}`} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                                {row.learnerName}
                            </Link>
                        ) : (
                            <span className="truncate text-body font-medium text-ink">{row.learnerName}</span>
                        )}
                        {row.learnerEmail ? <span className="truncate text-caption text-ink-3">{row.learnerEmail}</span> : null}
                    </div>
                </div>
            ),
        },
        { key: 'course', header: r.colCourse, width: '20%', cell: (row) => <span className="line-clamp-2 text-body text-ink">{row.courseTitle}</span> },
        { key: 'sections', header: r.colSections, width: '10%', cell: (row) => <span className="text-body text-ink tabular-nums">{r.sections(fmt(row.completedSections))}</span> },
        {
            key: 'status',
            header: r.colStatus,
            role: 'status',
            width: '13%',
            cell: (row) => {
                const meta = META[row.status] || META.NOT_STARTED;
                return (
                    <StatusPill tone={meta.tone} icon={meta.icon}>
                        {r.learnerStatus[row.status] || row.status}
                    </StatusPill>
                );
            },
        },
        {
            key: 'progressPercent',
            header: r.colProgress,
            width: '17%',
            sortable: true,
            cell: (row) => (
                <span className="flex items-center gap-2">
                    <ProgressBar value={row.progressPercent} label={r.progressOf(row.learnerName)} tone={row.status === 'COMPLETED' ? 'success' : 'brand'} className="min-w-0 flex-1" />
                    <span className="w-10 text-right text-body-sm text-ink-2 tabular-nums">{Math.round(row.progressPercent)}%</span>
                </span>
            ),
        },
        { key: 'enrolledAt', header: r.colEnrolled, width: '14%', sortable: true, cell: (row) => <span className="text-body text-ink-2 tabular-nums">{formatThaiDate(row.enrolledAt)}</span> },
    ];

    const sort = query.sort ? { key: query.sort.split(':')[0], direction: query.sort.split(':')[1] } : { key: 'enrolledAt', direction: 'desc' };
    const statusOptions = [{ value: '', label: r.filterAll }, ...STATUSES.map((s) => ({ value: s.toLowerCase(), label: r.learnerStatus[s] }))];
    const courseOptions = [{ value: '', label: r.filterAll }, ...courses];
    const groupOptions = [{ value: '', label: r.filterAll }, ...groups];
    const exportUrl = `/api/admin/reports/${NAME}/export${qs({ ...filters, format: 'csv', ...(admin ? { includeEmail: 1 } : {}) })}`;

    return (
        <AdminShell user={user} title={r.learnerTitle} actions={<ExportButton url={exportUrl} filename={`${NAME}.csv`} check={check} onAdjust={() => document.getElementById('report-search')?.focus()} />}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[260px]">
                    <Input
                        id="report-search"
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.learnerSearch}
                        placeholder={r.learnerSearch}
                        value={searchText}
                        maxLength={120}
                        onChange={(event) => setSearchText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') commitSearch(searchText);
                        }}
                        onBlur={() => commitSearch(searchText)}
                    />
                </div>
                <div className="xl:min-w-[180px]">
                    <Select aria-label={r.course} prefix={`${r.course}:`} options={courseOptions} value={query.courseId} onChange={(courseId) => update({ courseId })} />
                </div>
                {admin ? (
                    <div className="xl:min-w-[150px]">
                        <Select aria-label={r.group} prefix={`${r.group}:`} options={groupOptions} value={query.groupId} onChange={(groupId) => update({ groupId })} />
                    </div>
                ) : null}
                <div className="xl:min-w-[150px]">
                    <Select aria-label={r.status} prefix={`${r.status}:`} options={statusOptions} value={query.status} onChange={(status) => update({ status })} />
                </div>
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.date} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <section aria-label={r.summaryLabel} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                {summary.status === 'loading' ? (
                    <span aria-hidden="true" className="block h-2.5 w-full animate-pulse rounded-pill bg-muted motion-reduce:animate-none" />
                ) : (
                    <span aria-hidden="true" className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-pill bg-muted">
                        {STATUSES.map((s) => (counts[s] ? <span key={s} className={META[s].bar} style={{ width: `${pct(counts[s], total)}%` }} /> : null))}
                    </span>
                )}
                <dl className="m-0 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                    {STATUSES.map((s) => (
                        <div key={s} className="flex min-w-0 flex-col gap-1" aria-label={summary.status === 'ready' ? r.summaryItem(r.learnerStatus[s], counts[s] || 0, pct(counts[s] || 0, total)) : undefined}>
                            <dt className="flex items-center gap-1.5 text-caption text-ink-2">
                                <span aria-hidden="true" className={`inline-block size-2 rounded-pill ${META[s].dot}`} />
                                {r.learnerStatus[s]}
                            </dt>
                            <dd className="m-0 flex items-baseline gap-2">
                                {summary.status === 'loading' ? (
                                    <span className="inline-block h-7 w-12 animate-pulse rounded-tag bg-muted motion-reduce:animate-none" />
                                ) : summary.status === 'error' ? (
                                    <span className="text-body-sm text-ink-3">{r.never}</span>
                                ) : (
                                    <>
                                        <span className="text-h3 text-ink tabular-nums">{fmt(counts[s])}</span>
                                        <span className="text-caption text-ink-3 tabular-nums">{pct(counts[s] || 0, total)}%</span>
                                    </>
                                )}
                            </dd>
                        </div>
                    ))}
                </dl>
            </section>

            <DataTable
                label={r.learnerTable}
                columns={columns}
                rows={items}
                getRowId={(row) => row.enrollmentId}
                rowLabel={(row) => row.learnerName}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                sort={sort}
                onSortChange={(next) => update({ sort: next ? `${next.key}:${next.direction}` : '' })}
                footer={
                    list.status === 'ready' && Number(list.data?.total) > 0 ? (
                        <Pagination page={query.page} pageSize={PAGE_SIZE} total={Number(list.data.total)} unit={r.unit} onPageChange={(page) => update({ page })} />
                    ) : null
                }
            />
            {session.dialog}
        </AdminShell>
    );
}
