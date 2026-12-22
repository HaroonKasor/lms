'use client';

import { useMemo, useState } from 'react';
import { CircleCheck, CircleDot, Settings2, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { DataTable, DateRangePicker, Input, Pagination, Select, StatusPill } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getConsent, qs } from './api';
import { ExportButton, FilterBar, dateTime, fmt, pct, useServerData, useUrlQuery } from './parts';
import { CHOICES, SOURCES, parseConsentQuery } from './query';
import { r } from './strings';

const PAGE_SIZE = 20;
const CHOICE_META = {
    all: { tone: 'success', icon: CircleCheck, bar: 'bg-brand', dot: 'bg-brand' },
    custom: { tone: 'info', icon: Settings2, bar: 'bg-brand-tint', dot: 'bg-brand-tint' },
    essential: { tone: 'neutral', icon: CircleDot, bar: 'bg-line-strong', dot: 'bg-line-strong' },
};
export const consentParams = (query) => ({ q: query.q, choice: query.choice, source: query.source, dateFrom: query.dateFrom, dateTo: query.dateTo, page: query.page > 1 ? query.page : '' });

/**
 * F1 การยินยอมคุกกี้ (Figma 334:26893), states F3, export F2.
 * GET /api/admin/cookie-consent-logs: the listing carries no IP, user agent,
 * name or e-mail by design, so the user column is an id or "ผู้เยี่ยมชม".
 * The per-category acceptance card needs category totals the API does not
 * return yet (reported); the choice split below is three real totals.
 */
export default function ConsentLog({ user, initial }) {
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, consentParams);
    const [searchText, setSearchText] = useState(initial.q);
    const base = useMemo(() => ({ search: query.q, source: query.source, dateFrom: query.dateFrom, dateTo: query.dateTo }), [query.q, query.source, query.dateFrom, query.dateTo]);
    const params = { ...base, choice: query.choice, page: query.page, limit: PAGE_SIZE };
    const list = useServerData(() => getConsent(params), { key: JSON.stringify(params), check });
    const split = useServerData(
        () =>
            Promise.all(CHOICES.map((choice) => getConsent({ ...base, choice, limit: 1 }))).then((results) => {
                const failed = results.find((res) => !res.ok);
                return failed || { ok: true, status: 200, data: Object.fromEntries(CHOICES.map((c, i) => [c, Number(results[i].data?.total) || 0])) };
            }),
        { key: JSON.stringify(base), check },
    );
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const total = Number(list.data?.total) || 0;
    const counts = split.data || {};
    const sum = CHOICES.reduce((n, c) => n + (counts[c] || 0), 0);
    const filtered = Boolean(query.q || query.choice || query.source || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery(parseConsentQuery({}));
    };

    const yesNo = (on) =>
        on ? (
            <StatusPill tone="success" icon={CircleCheck}>
                {r.accepted}
            </StatusPill>
        ) : (
            <StatusPill tone="neutral" icon={CircleDot}>
                {r.declined}
            </StatusPill>
        );

    const columns = [
        { key: 'createdAt', header: r.colTime, width: '13%', cell: (row) => <span className="text-body text-ink tabular-nums">{dateTime(row.createdAt)}</span> },
        { key: 'consentId', header: r.colCode2, role: 'primary', width: '13%', cell: (row) => <span className="block truncate font-code text-body-sm text-ink">{String(row.consentId || '').slice(0, 8)}</span> },
        { key: 'user', header: r.colUser, width: '12%', cell: (row) => <span className="text-body text-ink-2">{row.userId ? r.userId(row.userId) : r.guest}</span> },
        {
            key: 'choice',
            header: r.colChoice,
            role: 'status',
            width: '15%',
            cell: (row) => {
                const meta = CHOICE_META[row.choice] || CHOICE_META.essential;
                return (
                    <StatusPill tone={meta.tone} icon={meta.icon}>
                        {r.choices[row.choice] || row.choice}
                    </StatusPill>
                );
            },
        },
        { key: 'analytics', header: r.colAnalytics, width: '11%', cell: (row) => yesNo(row.categories?.analytics) },
        { key: 'marketing', header: r.colMarketing, width: '11%', cell: (row) => yesNo(row.categories?.marketing) },
        { key: 'source', header: r.colSource, width: '15%', cell: (row) => <span className="text-body-sm text-ink-2">{r.sourceShort(row.source)}</span> },
        { key: 'policy', header: r.colPolicy, width: '10%', cell: (row) => <span className="font-code text-body-sm text-ink-2">{row.policyVersion}</span> },
    ];

    const exportUrl = `/api/admin/cookie-consent-logs${qs({ ...base, choice: query.choice, format: 'csv' })}`;

    return (
        <AdminShell user={user} title={r.consentTitle} actions={<ExportButton url={exportUrl} filename="cookie-consent-logs.csv" check={check} variant="primary" />}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[280px]">
                    <Input
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.consentSearch}
                        placeholder={r.consentSearch}
                        value={searchText}
                        maxLength={120}
                        onChange={(event) => setSearchText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') update({ q: searchText.trim().slice(0, 120) });
                        }}
                        onBlur={() => update({ q: searchText.trim().slice(0, 120) })}
                    />
                </div>
                <div className="xl:min-w-[170px]">
                    <Select aria-label={r.choice} prefix={`${r.choice}:`} options={[{ value: '', label: r.filterAll }, ...CHOICES.map((c) => ({ value: c, label: r.choices[c] }))]} value={query.choice} onChange={(choice) => update({ choice })} />
                </div>
                <div className="xl:min-w-[200px]">
                    <Select aria-label={r.source} prefix={`${r.source}:`} options={[{ value: '', label: r.filterAll }, ...SOURCES.map((s) => ({ value: s, label: r.sources[s] }))]} value={query.source} onChange={(source) => update({ source })} />
                </div>
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.period} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <section aria-labelledby="choices-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                <h2 id="choices-title" className="m-0 text-body-lg font-semibold text-ink">
                    {r.choicesTitle}
                </h2>
                {split.status === 'loading' ? (
                    <span aria-hidden="true" className="block h-2.5 w-full animate-pulse rounded-pill bg-muted motion-reduce:animate-none" />
                ) : (
                    <span aria-hidden="true" className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-pill bg-muted">
                        {['all', 'custom', 'essential'].map((c) => (counts[c] ? <span key={c} className={CHOICE_META[c].bar} style={{ width: `${pct(counts[c], sum)}%` }} /> : null))}
                    </span>
                )}
                <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3 sm:gap-4">
                    {['all', 'custom', 'essential'].map((c) => (
                        <li key={c} className="flex items-center justify-between gap-3 text-body sm:flex-col sm:items-start sm:gap-1 sm:border-l sm:border-line-subtle sm:pl-4 sm:first:border-l-0 sm:first:pl-0">
                            <span className="inline-flex items-center gap-2 text-ink">
                                <span aria-hidden="true" className={`inline-block size-2.5 rounded-pill ${CHOICE_META[c].dot}`} />
                                {c === 'all' ? r.choiceAll : r.choices[c]}
                            </span>
                            <span className="font-medium text-ink tabular-nums sm:text-h3">{split.status === 'ready' ? `${fmt(counts[c])} · ${pct(counts[c] || 0, sum)}%` : r.never}</span>
                        </li>
                    ))}
                </ul>
            </section>

            <DataTable
                label={r.consentTable}
                columns={columns}
                rows={items}
                rowLabel={(row) => row.consentId}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                footer={list.status === 'ready' && total > 0 ? <Pagination page={query.page} pageSize={PAGE_SIZE} total={total} unit={r.unit} onPageChange={(page) => update({ page })} /> : null}
            />
            {session.dialog}
        </AdminShell>
    );
}
