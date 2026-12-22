'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleCheck, CircleX, RotateCw, Search } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import AdminShell from '@/components/shells/AdminShell';
import { Button, DataTable, DateRangePicker, ErrorState, Input, Pagination, Select, Skeleton, StatusPill, formatThaiDate } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getAiFeedback, getAiWeekly, getChatAnalytics } from './api';
import { FilterBar, StatStrip, dateTime, fmt, useServerData, useUrlQuery } from './parts';
import { parseFeedbackQuery } from './query';
import { r } from './strings';

const WEEK_OPTIONS = [4, 8, 12];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function Card({ title, children, className = '', extra }) {
    return (
        <section className={`flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs ${className}`}>
            <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line-subtle px-5 py-3">
                <h2 className="m-0 text-body-lg font-semibold text-ink">{title}</h2>
                {extra}
            </div>
            {children}
        </section>
    );
}

function LoadOrError({ widget, title, children }) {
    if (widget.status === 'loading') {
        return (
            <div aria-busy="true" className="flex flex-col gap-4">
                <Skeleton height={96} className="rounded-card" />
                <Skeleton height={280} className="rounded-card" />
            </div>
        );
    }
    if (widget.status === 'error') {
        return (
            <div className="rounded-card border border-line bg-surface">
                <ErrorState title={title} message={widget.error} onRetry={widget.reload} retryLabel={r.retry} />
            </div>
        );
    }
    return children;
}

/**
 * A1 วิเคราะห์แชต (Figma 330:22256). GET /api/reports/chat-analytics?weeks=
 * returns totals, feedback by page and by intent (no learner identity, no chat
 * text). Not in the API yet (reported): conversations per week (the bar
 * chart), example questions, the conversation list A2 / A3.
 */
export function ChatAnalytics({ user, initialWeeks }) {
    const session = useSessionGuard();
    const { check } = session;
    const [weeks, setWeeks] = useState(initialWeeks);
    const [round, setRound] = useState(0);
    const data = useServerData(() => getChatAnalytics(weeks), { key: `${weeks}-${round}`, check });
    const totals = data.data?.totals || {};
    const byPage = Array.isArray(data.data?.byPage) ? data.data.byPage : [];
    const byIntent = Array.isArray(data.data?.byIntent) ? data.data.byIntent : [];
    const maxPage = Math.max(1, ...byPage.map((row) => Number(row.total) || 0));

    return (
        <AdminShell
            user={user}
            title={r.chatTitle}
            actions={
                <Button variant="secondary" leadingIcon={RotateCw} onClick={() => setRound((n) => n + 1)}>
                    {r.refresh}
                </Button>
            }
        >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-elev-xs">
                <div className="w-full sm:w-[220px]">
                    <Select aria-label={r.period} prefix={r.period} options={WEEK_OPTIONS.map((n) => ({ value: String(n), label: r.weeksLabel(n) }))} value={String(weeks)} onChange={(v) => setWeeks(Number(v))} />
                </div>
                {data.status === 'ready' ? <p className="m-0 text-caption text-ink-3">{r.dataAt(dateTime(data.data.generatedAt))}</p> : null}
            </div>
            <LoadOrError widget={data} title={r.loadError}>
                <StatStrip
                    label={r.chatTitle}
                    items={[
                        { label: r.statConversations, value: fmt(totals.conversations) },
                        { label: r.statFeedback, value: fmt(totals.feedback?.total) },
                        { label: r.statHelpful, value: `${fmt(totals.feedback?.helpfulRatePercent)}%` },
                        { label: r.statFallback, value: `${fmt(totals.fallbackRatePercent)}%` },
                        { label: r.statFirstResponse, value: r.seconds((Number(totals.averageFirstResponseMs) || 0) / 1000) },
                    ]}
                />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Card title={r.byPageTitle}>
                        {byPage.length === 0 ? (
                            <p className="m-0 px-5 py-10 text-center text-body text-ink-2">{r.noData}</p>
                        ) : (
                            <ul className="m-0 flex list-none flex-col gap-3 p-5">
                                {byPage.slice(0, 8).map((row) => (
                                    <li key={row.pagePath} aria-label={`${row.pagePath} ${row.total}`} className="grid grid-cols-[minmax(0,1fr)_3rem_minmax(0,5rem)] items-center gap-3 text-body-sm">
                                        <span aria-hidden="true" className="truncate font-code text-ink">{row.pagePath}</span>
                                        <span aria-hidden="true" className="text-right font-semibold text-ink tabular-nums">{fmt(row.total)}</span>
                                        <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-pill bg-muted">
                                            <span className="block h-full rounded-pill bg-brand" style={{ width: `${Math.round(((Number(row.total) || 0) / maxPage) * 100)}%` }} />
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                    <Card title={r.byIntentTitle}>
                        {byIntent.length === 0 ? (
                            <p className="m-0 px-5 py-10 text-center text-body text-ink-2">{r.noData}</p>
                        ) : (
                            <ul className="m-0 list-none p-0">
                                {byIntent.slice(0, 8).map((row) => (
                                    <li key={row.intent} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-t border-line-subtle px-5 py-3 text-body first:border-t-0">
                                        <span className="truncate text-ink">{row.intent}</span>
                                        <span className="text-ink tabular-nums">{fmt(row.total)}</span>
                                        <span className="w-16 text-right text-body-sm text-ink-2 tabular-nums">{fmt(row.notHelpfulRatePercent)}%</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                </div>
            </LoadOrError>
            {session.dialog}
        </AdminShell>
    );
}

const feedbackParams = (q) => ({ q: q.q, rating: q.rating, course: q.course, dateFrom: q.dateFrom, dateTo: q.dateTo, page: q.page > 1 ? q.page : '' });

/**
 * C1 ฟีดแบ็ก AI (Figma 333:24375), states C1b. GET /api/reports/ai-feedback
 * (admin only) strips identity fields, so the "ผู้ใช้" column is not shown;
 * CSV export and the single-item drawer C2 need API support (reported).
 */
export function AiFeedback({ user, initial }) {
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, feedbackParams);
    const [searchText, setSearchText] = useState(initial.q);
    const params = { page: query.page, limit: 20, rating: query.rating || 'all', course: query.course, q: query.q, fromDate: query.dateFrom, toDate: query.dateTo };
    const list = useServerData(() => getAiFeedback(params), { key: JSON.stringify(params), check });
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const total = Number(list.data?.total ?? list.data?.totalCount) || 0;
    const summary = list.data?.summary || {};
    const courses = useMemo(() => (Array.isArray(list.data?.filters?.courses) ? list.data.filters.courses : []), [list.data]);
    const filtered = Boolean(query.q || query.rating || query.course || query.dateFrom || query.dateTo);
    const clear = () => {
        setSearchText('');
        setQuery(parseFeedbackQuery({}));
    };
    const all = (Number(summary.helpfulCount) || 0) + (Number(summary.notHelpfulCount) || 0);

    const columns = [
        { key: 'createdAt', header: r.colDate, width: '13%', cell: (row) => <span className="text-body text-ink tabular-nums">{dateTime(row.createdAt)}</span> },
        {
            key: 'rating',
            header: r.colRating,
            role: 'status',
            width: '15%',
            cell: (row) =>
                row.rating === 'up' ? (
                    <StatusPill tone="success" icon={CircleCheck}>
                        {r.ratings.up}
                    </StatusPill>
                ) : (
                    <StatusPill tone="danger" icon={CircleX}>
                        {r.ratings.down}
                    </StatusPill>
                ),
        },
        { key: 'course', header: r.colCourse, role: 'primary', width: '22%', cell: (row) => <span className="line-clamp-2 text-body text-ink">{row.courseTitle === '-' ? r.never : row.courseTitle}</span> },
        { key: 'reason', header: r.colReason, width: '18%', cell: (row) => <span className="line-clamp-2 text-body text-ink-2">{row.reason === '-' ? r.never : row.reason}</span> },
        { key: 'answer', header: r.colAnswer, width: '32%', cell: (row) => <span className="line-clamp-2 text-body text-ink">{row.assistantMessage === '-' ? r.never : row.assistantMessage}</span> },
    ];

    return (
        <AdminShell user={user} title={r.feedbackTitle}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[280px]">
                    <Input
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.feedbackSearch}
                        placeholder={r.feedbackSearch}
                        value={searchText}
                        maxLength={120}
                        onChange={(event) => setSearchText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') update({ q: searchText.trim().slice(0, 120) });
                        }}
                        onBlur={() => update({ q: searchText.trim().slice(0, 120) })}
                    />
                </div>
                <div className="xl:min-w-[160px]">
                    <Select aria-label={r.rating} prefix={`${r.rating}:`} options={[{ value: '', label: r.filterAll }, { value: 'up', label: r.ratings.up }, { value: 'down', label: r.ratings.down }]} value={query.rating} onChange={(rating) => update({ rating })} />
                </div>
                <div className="xl:min-w-[180px]">
                    <Select aria-label={r.course} prefix={`${r.course}:`} options={[{ value: '', label: r.filterAll }, ...courses.map((c) => ({ value: c.name, label: c.name }))]} value={query.course} onChange={(course) => update({ course })} />
                </div>
                <div className="xl:w-[240px]">
                    <DateRangePicker aria-label={r.period} value={{ from: query.dateFrom || null, to: query.dateTo || null }} onChange={(range) => update({ dateFrom: range?.from || '', dateTo: range?.to || '' })} />
                </div>
            </FilterBar>

            <StatStrip
                label={r.feedbackTitle}
                loading={list.status === 'loading'}
                items={[
                    { label: r.statFeedbackAll, value: fmt(all) },
                    { label: r.statUseful, value: fmt(summary.helpfulCount) },
                    { label: r.statNotUseful, value: fmt(summary.notHelpfulCount) },
                    { label: r.statNotUsefulRate, value: `${fmt(summary.notHelpfulRatePercent)}%` },
                ]}
            />

            <DataTable
                label={r.feedbackTable}
                columns={columns}
                rows={items}
                rowLabel={(row) => row.courseTitle}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                footer={list.status === 'ready' && total > 0 ? <Pagination page={query.page} pageSize={20} total={total} unit={r.unit} onPageChange={(page) => update({ page })} /> : null}
            />
            {session.dialog}
        </AdminShell>
    );
}

const DAY_MONTH = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
const DAY_ONLY = new Intl.DateTimeFormat('th-TH', { day: 'numeric', timeZone: 'Asia/Bangkok' });

/** "2026-10-20" → "20–26 ต.ค." (or "29 ก.ย.–5 ต.ค." across months). */
export function weekRange(iso) {
    const from = new Date(`${iso}T00:00:00+07:00`);
    if (Number.isNaN(from.getTime())) return '';
    const to = new Date(from.getTime() + 6 * 86_400_000);
    const sameMonth = from.toLocaleString('en', { month: 'numeric', timeZone: 'Asia/Bangkok' }) === to.toLocaleString('en', { month: 'numeric', timeZone: 'Asia/Bangkok' });
    return sameMonth ? `${DAY_ONLY.format(from)}–${DAY_MONTH.format(to)}` : `${DAY_MONTH.format(from)}–${DAY_MONTH.format(to)}`;
}
const weekTick = (iso) => formatThaiDate(iso).replace(/\s\d{4}$/, '');

/**
 * D1 สรุป AI รายสัปดาห์ (Figma 333:25316). GET /api/reports/ai-insight-weekly
 * gives feedback counts per week. The week picker (Figma "สัปดาห์ 20–26 ต.ค.")
 * moves through those weeks; the stat strip shows the picked week and the
 * trend table marks it. The AI-written summary, top reasons / courses and
 * "สร้างสรุปใหม่" need API support (reported).
 */
export function AiWeekly({ user }) {
    const session = useSessionGuard();
    const { check } = session;
    const data = useServerData(() => getAiWeekly(8), { key: '8', check });
    const weekly = useMemo(() => (Array.isArray(data.data?.weekly) ? data.data.weekly : []), [data.data]);
    const [picked, setPicked] = useState(null);
    const index = picked === null ? weekly.length - 1 : Math.min(picked, weekly.length - 1);
    const week = weekly[index] || {};
    const empty = weekly.every((w) => !Number(w.total));
    const summary = weekly.map((w) => r.weekSummary(weekRange(w.weekStart), fmt(w.total), fmt(w.notHelpful))).join(' ');
    const weekOptions = weekly.map((w, i) => ({ value: String(i), label: weekRange(w.weekStart) })).reverse();

    return (
        <AdminShell user={user} title={r.weeklyTitle}>
            <LoadOrError widget={data} title={r.loadError}>
                <div className="flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface p-4 shadow-elev-xs">
                    <Button variant="secondary" size="sm" icon={ChevronLeft} aria-label={r.prevWeek} disabled={index <= 0} onClick={() => setPicked(index - 1)} />
                    <div className="min-w-0 flex-1 sm:w-[240px] sm:flex-none">
                        <Select aria-label={r.weekPick} prefix={`${r.weekPick}`} options={weekOptions} value={String(index)} onChange={(value) => setPicked(Number(value))} />
                    </div>
                    <Button variant="secondary" size="sm" icon={ChevronRight} aria-label={r.nextWeek} disabled={index >= weekly.length - 1} onClick={() => setPicked(index + 1)} />
                </div>
                <StatStrip
                    label={r.weeklyTitle}
                    items={[
                        { label: r.weeklyStatTotal, value: fmt(week.total) },
                        { label: r.weeklyStatNot, value: fmt(week.notHelpful) },
                        { label: r.weeklyStatRate, value: week.total ? `${fmt(week.notHelpfulRatePercent)}%` : r.never },
                        { label: r.weeklyStatReason, value: week.total ? `${fmt(Math.round((Number(week.withReason) / Number(week.total)) * 100))}%` : r.never },
                    ]}
                />
                <Card title={r.trendTitle}>
                    <p className="sr-only">{summary}</p>
                    {empty ? (
                        <p className="m-0 px-5 py-8 text-center text-body text-ink-2">{r.noData}</p>
                    ) : (
                        <div aria-hidden="true" className="h-[220px] w-full shrink-0 px-3 pt-4">
                            <ResponsiveContainer width="100%" height={210}>
                                <BarChart data={weekly.map((w) => ({ week: weekTick(w.weekStart), helpful: w.helpful, notHelpful: w.notHelpful }))} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                                    <CartesianGrid stroke="#eceef2" vertical={false} />
                                    <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fill: '#6a7284', fontSize: 12 }} />
                                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#6a7284', fontSize: 12 }} width={40} />
                                    <Tooltip cursor={{ fill: '#f5f6f8' }} />
                                    <Bar dataKey="helpful" name={r.colHelpful} stackId="a" fill="#1570ef" isAnimationActive={false} />
                                    <Bar dataKey="notHelpful" name={r.colNotHelpful} stackId="a" fill="#f04438" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                    <ul aria-label={r.trendTitle} className="m-0 list-none p-0">
                        <li aria-hidden="true" className="hidden grid-cols-[minmax(0,1.2fr)_repeat(5,minmax(0,1fr))] gap-3 bg-subtle px-5 py-2.5 text-caption font-medium text-ink-2 md:grid">
                            <span>{r.colWeek}</span>
                            <span>{r.colTotal}</span>
                            <span>{r.colHelpful}</span>
                            <span>{r.colNotHelpful}</span>
                            <span>{r.colWithReason}</span>
                            <span>{r.colNotRate}</span>
                        </li>
                        {weekly
                            .map((w, i) => ({ w, i }))
                            .reverse()
                            .map(({ w, i }) => (
                                <li key={w.weekStart} aria-current={i === index ? 'true' : undefined} className={`grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line-subtle px-5 py-3 text-body tabular-nums md:grid-cols-[minmax(0,1.2fr)_repeat(5,minmax(0,1fr))] ${i === index ? 'bg-brand-soft' : ''}`}>
                                    <span className="col-span-2 font-medium text-ink md:col-span-1">{weekRange(w.weekStart)}</span>
                                    <span className="text-ink"><span className="text-ink-2 md:sr-only">{r.colTotal} </span>{fmt(w.total)}</span>
                                    <span className="text-ink"><span className="text-ink-2 md:sr-only">{r.colHelpful} </span>{fmt(w.helpful)}</span>
                                    <span className="text-ink"><span className="text-ink-2 md:sr-only">{r.colNotHelpful} </span>{fmt(w.notHelpful)}</span>
                                    <span className="text-ink"><span className="text-ink-2 md:sr-only">{r.colWithReason} </span>{fmt(w.withReason)}</span>
                                    <span className="text-ink"><span className="text-ink-2 md:sr-only">{r.colNotRate} </span>{w.total ? `${fmt(w.notHelpfulRatePercent)}%` : r.never}</span>
                                </li>
                            ))}
                    </ul>
                </Card>
            </LoadOrError>
            {session.dialog}
        </AdminShell>
    );
}
