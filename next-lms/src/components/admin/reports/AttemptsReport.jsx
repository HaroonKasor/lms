'use client';

import { useMemo, useState } from 'react';
import { CircleCheck, CircleDot, CircleX, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Avatar, DataTable, DateRangePicker, Input, Pagination, Select, StatusPill } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getReport, qs } from './api';
import { ExportButton, FilterBar, StatStrip, dateTime, fmt, pct, useServerData, useUrlQuery } from './parts';
import { parseReportQuery, reportParams } from './query';
import { r } from './strings';
import { useFilterOptions, useLearnerNames } from './useOptions';

const PAGE_SIZE = 20;

/** "12:40" from start → submit; "" when not submitted. */
export function duration(startedAt, submittedAt) {
    const a = startedAt ? new Date(startedAt).getTime() : Number.NaN;
    const b = submittedAt ? new Date(submittedAt).getTime() : Number.NaN;
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return '';
    const s = Math.round((b - a) / 1000);
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function resultOf(row) {
    if (!row.submittedAt) return { key: 'pending', tone: 'neutral', icon: CircleDot, label: row.timedOut ? r.timedOut : r.notSubmitted };
    return row.passed ? { key: 'passed', tone: 'success', icon: CircleCheck, label: r.passed } : { key: 'failed', tone: 'danger', icon: CircleX, label: r.failed };
}

/**
 * R2.1 คะแนนสอบ (Figma 319:19551) and R3.1 ประวัติการทำแบบทดสอบ (319:20248):
 * both read quiz attempts (/api/admin/reports/examination-score |
 * attempt-history). The rows carry a learner id only; admins see the name
 * from /api/users, instructors the id. Pre/post comparison and the score
 * distribution need aggregates the API does not return (reported).
 */
export default function AttemptsReport({ user, initial, name }) {
    const admin = String(user?.role || '').toLowerCase() === 'admin';
    const title = name === 'examination-score' ? r.scoreTitle : r.historyTitle;
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, reportParams);
    const [searchText, setSearchText] = useState(initial.q);
    const { courses, groups } = useFilterOptions({ admin });
    const names = useLearnerNames({ admin });
    const filters = useMemo(() => reportParams({ ...query, page: 1, sort: '' }), [query]);
    const params = { ...reportParams(query), pageSize: PAGE_SIZE };
    const list = useServerData(() => getReport(name, params), { key: JSON.stringify(params), check });
    const totals = useServerData(
        () =>
            Promise.all([getReport(name, { ...filters, status: '', pageSize: 1 }), getReport(name, { ...filters, status: 'passed', pageSize: 1 })]).then(([all, passed]) =>
                !all.ok ? all : !passed.ok ? passed : { ok: true, status: 200, data: { all: Number(all.data?.total) || 0, passed: Number(passed.data?.total) || 0 } },
            ),
        { key: JSON.stringify({ ...filters, status: '' }), check },
    );

    const filtered = Boolean(query.q || query.courseId || query.groupId || query.status || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery({ ...parseReportQuery({}), page: 1 });
    };
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const t = totals.data || { all: 0, passed: 0 };
    const learnerName = (id) => names.get(Number(id)) || r.learnerId(id);

    const columns = [
        {
            key: 'learner',
            header: r.colLearner,
            role: 'primary',
            width: '22%',
            cell: (row) => (
                <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={learnerName(row.learnerId)} size="sm" />
                    <span className="truncate text-body font-medium text-ink">{learnerName(row.learnerId)}</span>
                </div>
            ),
        },
        { key: 'quiz', header: r.colQuiz, width: '24%', cell: (row) => <span className="line-clamp-2 text-body text-ink">{row.quizTitle}</span> },
        { key: 'attemptNo', header: r.colAttemptNo, width: '8%', cell: (row) => <span className="text-body text-ink tabular-nums">{fmt(row.attemptNo)}</span> },
        { key: 'startedAt', header: r.colStarted, width: '14%', sortable: true, cell: (row) => <span className="text-body text-ink-2 tabular-nums">{dateTime(row.startedAt)}</span> },
        { key: 'duration', header: r.colDuration, width: '9%', cell: (row) => <span className="text-body text-ink-2 tabular-nums">{duration(row.startedAt, row.submittedAt) || r.never}</span> },
        { key: 'score', header: r.colScore, width: '9%', sortable: true, cell: (row) => <span className="text-body text-ink tabular-nums">{row.score === null || row.score === undefined ? r.never : fmt(row.score)}</span> },
        {
            key: 'result',
            header: r.colResult,
            role: 'status',
            width: '14%',
            cell: (row) => {
                const res = resultOf(row);
                return (
                    <StatusPill tone={res.tone} icon={res.icon}>
                        {res.label}
                    </StatusPill>
                );
            },
        },
    ];

    const sort = query.sort ? { key: query.sort.split(':')[0], direction: query.sort.split(':')[1] } : { key: 'startedAt', direction: 'desc' };
    const statusOptions = [
        { value: '', label: r.filterAll },
        { value: 'passed', label: r.passed },
        { value: 'failed', label: r.failed },
    ];
    const exportUrl = `/api/admin/reports/${name}/export${qs({ ...filters, format: 'csv' })}`;

    return (
        <AdminShell user={user} title={title} actions={<ExportButton url={exportUrl} filename={`${name}.csv`} check={check} onAdjust={() => document.getElementById('report-search')?.focus()} />}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[240px]">
                    <Input
                        id="report-search"
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.attemptSearch}
                        placeholder={r.attemptSearch}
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
                {admin ? (
                    <div className="xl:min-w-[150px]">
                        <Select aria-label={r.group} prefix={`${r.group}:`} options={[{ value: '', label: r.filterAll }, ...groups]} value={query.groupId} onChange={(groupId) => update({ groupId })} />
                    </div>
                ) : null}
                <div className="xl:min-w-[140px]">
                    <Select aria-label={r.result} prefix={`${r.result}:`} options={statusOptions} value={query.status} onChange={(status) => update({ status })} />
                </div>
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.date} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <StatStrip
                label={title}
                loading={totals.status === 'loading'}
                items={[
                    { label: r.statAttempts, value: fmt(t.all) },
                    { label: r.statPassed, value: fmt(t.passed) },
                    { label: r.statFailed, value: fmt(Math.max(0, t.all - t.passed)) },
                    { label: r.statPassRate, value: `${pct(t.passed, t.all)}%` },
                ]}
            />

            <DataTable
                label={r.attemptTable}
                columns={columns}
                rows={items}
                getRowId={(row) => row.attemptId}
                rowLabel={(row) => `${learnerName(row.learnerId)} ${row.quizTitle}`}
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
