'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, DataTable, DateRangePicker, Drawer, Input, Pagination, Select } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getReport, qs } from './api';
import { ExportButton, FilterBar, StatStrip, dateTime, fmt, useServerData, useUrlQuery } from './parts';
import { parseReportQuery, reportParams } from './query';
import { r } from './strings';
import { useFilterOptions, useLearnerNames } from './useOptions';

const NAME = 'lrs';
const PAGE_SIZE = 20;

/** "http://adlnet.gov/expapi/verbs/completed" → "completed". */
export const verbKey = (verb) => String(verb || '').split(/[/#]/).filter(Boolean).pop() || '';

/**
 * R5.1 ข้อมูล xAPI (Figma 321:21109) + R5.2 drawer (321:21655). The report
 * returns statement metadata only (no raw JSON, no result) — the drawer shows
 * what exists; raw JSON and the result column are reported as gaps.
 */
export default function LrsReport({ user, initial }) {
    const admin = String(user?.role || '').toLowerCase() === 'admin';
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, reportParams);
    const [searchText, setSearchText] = useState(initial.q);
    const [open, setOpen] = useState(null);
    const { courses } = useFilterOptions({ admin });
    const names = useLearnerNames({ admin });
    const filters = useMemo(() => reportParams({ ...query, page: 1, sort: '' }), [query]);
    const params = { ...reportParams(query), pageSize: PAGE_SIZE };
    const list = useServerData(() => getReport(NAME, params), { key: JSON.stringify(params), check });

    const filtered = Boolean(query.q || query.courseId || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery({ ...parseReportQuery({}), page: 1 });
    };
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const total = Number(list.data?.total) || 0;
    const actor = (id) => (id ? names.get(Number(id)) || r.actorId(id) : r.never);
    const verbLabel = (verb) => r.verbs[verbKey(verb)] || verbKey(verb) || r.never;

    const columns = [
        { key: 'receivedAt', header: r.colTime, width: '16%', sortable: true, cell: (row) => <span className="text-body text-ink tabular-nums">{dateTime(row.receivedAt, { seconds: true })}</span> },
        { key: 'actor', header: r.colActor, role: 'primary', width: '22%', cell: (row) => <span className="truncate text-body font-medium text-ink">{actor(row.actorId)}</span> },
        {
            key: 'verb',
            header: r.colVerb,
            width: '18%',
            cell: (row) => (
                <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body text-ink">{verbLabel(row.verb)}</span>
                    <span className="truncate font-code text-caption text-ink-3">{verbKey(row.verb)}</span>
                </span>
            ),
        },
        { key: 'object', header: r.colObject, width: '34%', cell: (row) => <span className="block truncate font-code text-body-sm text-ink-2">{row.object}</span> },
        {
            key: 'view',
            header: <span className="sr-only">{r.view}</span>,
            width: '10%',
            cell: (row) => (
                <Button variant="ghost" size="sm" onClick={() => setOpen(row)}>
                    {r.view}
                </Button>
            ),
        },
    ];
    const sort = query.sort ? { key: query.sort.split(':')[0], direction: query.sort.split(':')[1] } : { key: 'receivedAt', direction: 'desc' };
    const exportUrl = `/api/admin/reports/${NAME}/export${qs({ ...filters, format: 'csv' })}`;

    return (
        <AdminShell user={user} title={r.lrsTitle} actions={<ExportButton url={exportUrl} filename="lrs.csv" check={check} onAdjust={() => document.getElementById('report-search')?.focus()} />}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[260px]">
                    <Input
                        id="report-search"
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.lrsSearch}
                        placeholder={r.lrsSearch}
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
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.period} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <StatStrip
                label={r.lrsTitle}
                loading={list.status === 'loading'}
                items={[
                    { label: r.statStatements, value: fmt(total) },
                    { label: r.statLatest, value: query.page === 1 && items[0] ? dateTime(items[0].receivedAt, { seconds: true }) : r.never },
                ]}
            />

            <DataTable
                label={r.lrsTable}
                columns={columns}
                rows={items}
                rowLabel={(row) => row.statementId}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                sort={sort}
                onSortChange={(next) => update({ sort: next ? `${next.key}:${next.direction}` : '' })}
                footer={list.status === 'ready' && total > 0 ? <Pagination page={query.page} pageSize={PAGE_SIZE} total={total} unit={r.unit} onPageChange={(page) => update({ page })} /> : null}
            />

            <Drawer open={Boolean(open)} onClose={() => setOpen(null)} title={r.statementTitle}>
                {open ? (
                    <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3 text-body">
                        <dt className="text-body-sm text-ink-2">{r.fieldStatementId}</dt>
                        <dd className="m-0 break-all font-code text-body-sm text-ink">{open.statementId}</dd>
                        <dt className="text-body-sm text-ink-2">{r.colActor}</dt>
                        <dd className="m-0 text-ink">{actor(open.actorId)}</dd>
                        <dt className="text-body-sm text-ink-2">{r.colVerb}</dt>
                        <dd className="m-0 break-all text-ink">
                            {verbLabel(open.verb)} <span className="font-code text-caption text-ink-3">{open.verb}</span>
                        </dd>
                        <dt className="text-body-sm text-ink-2">{r.colObject}</dt>
                        <dd className="m-0 break-all font-code text-body-sm text-ink">{open.object}</dd>
                        <dt className="text-body-sm text-ink-2">{r.fieldReceived}</dt>
                        <dd className="m-0 text-ink tabular-nums">{dateTime(open.receivedAt, { seconds: true })}</dd>
                    </dl>
                ) : null}
            </Drawer>
            {session.dialog}
        </AdminShell>
    );
}
