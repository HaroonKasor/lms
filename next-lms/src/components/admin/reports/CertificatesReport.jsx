'use client';

import { useMemo, useState } from 'react';
import { CircleCheck, CircleX, Clock, Copy, Eye, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Avatar, DataTable, DateRangePicker, Input, Pagination, Select, StatusPill, formatThaiDate, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getCertificateQueueTotal, getReport, qs } from './api';
import { ExportButton, FilterBar, StatStrip, fmt, useServerData, useUrlQuery } from './parts';
import { parseReportQuery, reportParams } from './query';
import { r } from './strings';
import { useFilterOptions } from './useOptions';

const NAME = 'certificates';
const PAGE_SIZE = 20;
// The report knows issued certificates only (R5-7): pending requests live in
// the approval queue, not here.
const STATUSES = ['issued', 'revoked', 'expired'];
const META = {
    issued: { tone: 'success', icon: CircleCheck },
    revoked: { tone: 'danger', icon: CircleX },
    expired: { tone: 'neutral', icon: Clock },
};

/**
 * R4.1 ใบประกาศ (Figma 320:20430). Read-only: revoking (R4.2 / R4.3) has no
 * endpoint on the new report API (the legacy one needs an enrolment id the
 * report does not return) — reported. Menu: open the public verify page,
 * copy the verification code.
 */
export default function CertificatesReport({ user, initial }) {
    const admin = String(user?.role || '').toLowerCase() === 'admin';
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, reportParams);
    const [searchText, setSearchText] = useState(initial.q);
    const { courses } = useFilterOptions({ admin });
    // A status the report does not support (e.g. an old ?status=pending link) is ignored, never sent.
    const safeQuery = useMemo(() => (STATUSES.includes(query.status) ? query : { ...query, status: '' }), [query]);
    const filters = useMemo(() => reportParams({ ...safeQuery, page: 1, sort: '' }), [safeQuery]);
    const params = { ...reportParams(safeQuery), pageSize: PAGE_SIZE };
    const list = useServerData(() => getReport(NAME, params), { key: JSON.stringify(params), check });
    const totals = useServerData(
        () =>
            Promise.all(['', 'issued', 'revoked'].map((status) => getReport(NAME, { ...filters, status, pageSize: 1 }))).then((results) => {
                const failed = results.find((res) => !res.ok);
                if (failed) return failed;
                const [all, issued, revoked] = results.map((res) => Number(res.data?.total) || 0);
                return { ok: true, status: 200, data: { all, issued, revoked } };
            }),
        { key: JSON.stringify({ ...filters, status: '' }), check },
    );
    // Pending requests: the admin approval queue (it ignores this report's filters,
    // hence "ทั้งหมด"). Instructors get 403 there, so they never ask and see no tile.
    const queue = useServerData(() => (admin ? getCertificateQueueTotal() : Promise.resolve({ ok: true, status: 200, data: null })), { key: `queue:${admin}`, check });

    const filtered = Boolean(query.q || query.courseId || safeQuery.status || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery({ ...parseReportQuery({}), page: 1 });
    };
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const t = totals.data || { all: 0, issued: 0, revoked: 0 };

    const copy = async (code) => {
        try {
            await navigator.clipboard.writeText(code);
            toast.success(r.copied);
        } catch {
            toast.error(r.copyFailed);
        }
    };

    const columns = [
        {
            key: 'recipient',
            header: r.colRecipient,
            role: 'primary',
            width: '24%',
            cell: (row) => (
                <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={row.recipientName || '—'} size="sm" />
                    <span className="truncate text-body font-medium text-ink">{row.recipientName || r.never}</span>
                </div>
            ),
        },
        {
            key: 'course',
            header: r.colCourse,
            width: '24%',
            cell: (row) => <span className="line-clamp-2 text-body text-ink">{row.courseTitle || (row.pathTitle ? `${r.path} · ${row.pathTitle}` : r.never)}</span>,
        },
        { key: 'code', header: r.colCode, width: '22%', cell: (row) => <span className="block truncate font-code text-body-sm text-ink-2">{row.verifyCode}</span> },
        { key: 'issuedAt', header: r.colIssued, width: '14%', sortable: true, cell: (row) => <span className="text-body text-ink-2 tabular-nums">{formatThaiDate(row.issuedAt) || r.never}</span> },
        {
            key: 'status',
            header: r.colStatus,
            role: 'status',
            width: '16%',
            sortable: true,
            cell: (row) => {
                const meta = META[row.status] || META.expired;
                return (
                    <StatusPill tone={meta.tone} icon={meta.icon}>
                        {r.certStatus[row.status] || row.status}
                    </StatusPill>
                );
            },
        },
    ];

    const rowMenu = (row) => [
        { label: r.menuView, icon: Eye, onSelect: () => window.open(`/verify/${encodeURIComponent(row.verifyCode)}`, '_blank', 'noopener,noreferrer') },
        { label: r.menuCopy, icon: Copy, onSelect: () => copy(row.verifyCode) },
    ];

    const sort = query.sort ? { key: query.sort.split(':')[0], direction: query.sort.split(':')[1] } : { key: 'issuedAt', direction: 'desc' };
    const statusOptions = [{ value: '', label: r.filterAll }, ...STATUSES.map((s) => ({ value: s, label: r.certStatus[s] }))];
    const exportUrl = `/api/admin/reports/${NAME}/export${qs({ ...filters, format: 'csv' })}`;

    return (
        <AdminShell user={user} title={r.certTitle} actions={<ExportButton url={exportUrl} filename={`${NAME}.csv`} check={check} onAdjust={() => document.getElementById('report-search')?.focus()} />}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[260px]">
                    <Input
                        id="report-search"
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.certSearch}
                        placeholder={r.certSearch}
                        value={searchText}
                        maxLength={120}
                        onChange={(event) => setSearchText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') update({ q: searchText.trim().slice(0, 120) });
                        }}
                        onBlur={() => update({ q: searchText.trim().slice(0, 120) })}
                    />
                </div>
                <div className="xl:min-w-[180px]">
                    <Select aria-label={r.course} prefix={`${r.course}:`} options={[{ value: '', label: r.filterAll }, ...courses]} value={query.courseId} onChange={(courseId) => update({ courseId })} />
                </div>
                <div className="xl:min-w-[200px]">
                    <Select aria-label={r.certStatusLabel} prefix={`${r.certStatusLabel}:`} options={statusOptions} value={safeQuery.status} onChange={(status) => update({ status })} />
                </div>
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.colIssued} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <StatStrip
                label={r.certTitle}
                loading={totals.status === 'loading' || (admin && queue.status === 'loading')}
                items={[
                    { label: r.statIssued, value: fmt(t.all) },
                    { label: r.statActive, value: fmt(t.issued), dot: 'bg-success' },
                    { label: r.statRevoked, value: fmt(t.revoked), dot: 'bg-danger' },
                    ...(admin ? [{ label: r.statPending, value: queue.status === 'ready' ? fmt(Number(queue.data?.total) || 0) : '—', dot: 'bg-brand' }] : []),
                ]}
            />

            <DataTable
                label={r.certTable}
                columns={columns}
                rows={items}
                rowLabel={(row) => row.recipientName || row.verifyCode}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                sort={sort}
                onSortChange={(next) => update({ sort: next ? `${next.key}:${next.direction}` : '' })}
                rowMenu={rowMenu}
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
