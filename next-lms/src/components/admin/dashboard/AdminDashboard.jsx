'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Award, CircleCheck, CircleX, FileText, GraduationCap, ListChecks, Upload, UserPlus, Users } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Select, StatusPill, buttonClasses, cx } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, getActivity, getDashboard, getFailedTranscripts, getMediaItems, getStats } from './api';
import { activityRows, agoText, failedTranscripts, num, RANGES, topCourseRows, trendPoints, trendTotals } from './model';
import { Card, CardEmpty, CardError, KpiTile, SkeletonRows, useWidget } from './parts';
import { d } from './strings';
import TrendChart from './TrendChart';

const ACTIVITY_ICON = { USER: UserPlus, ENROLLMENT: CircleCheck, CERTIFICATE: Award, CERTIFICATE_TEMPLATE: Award, GROUP: Users, COURSE: GraduationCap, COURSE_COVER: Upload, QUESTIONNAIRE: ListChecks };

/** Keep ?range= in the address bar without a server round trip. */
export function useRange(initial) {
    const [range, setRange] = useState(initial);
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (range === '30d') params.delete('range');
        else params.set('range', range);
        const next = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [range]);
    return [range, setRange];
}

export function RangeSelect({ value, onChange }) {
    return (
        <div className="w-full sm:w-[200px]">
            <Select aria-label={d.rangeLabel} prefix={d.rangeLabel} options={RANGES.map((key) => ({ value: key, label: d.ranges[key] }))} value={value} onChange={onChange} />
        </div>
    );
}

export function Legend() {
    return (
        <p aria-hidden="true" className="m-0 flex items-center gap-4 text-caption text-ink-2">
            <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-pill bg-brand" />
                {d.seriesEnrolments}
            </span>
            <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-pill bg-success" />
                {d.seriesCompletions}
            </span>
        </p>
    );
}

/** The trend card body for any dashboard result (loading / error / chart + text summary). */
export function TrendBody({ widget }) {
    const points = useMemo(() => trendPoints(widget.data?.trend), [widget.data]);
    if (widget.status === 'loading') {
        return (
            <div aria-hidden="true" className="flex flex-1 items-end gap-2 px-5 pb-6 pt-8">
                {[40, 65, 50, 80, 60, 90, 70].map((h, i) => (
                    <span key={i} className="flex-1 animate-pulse rounded-tag bg-muted motion-reduce:animate-none" style={{ height: `${h * 2}px` }} />
                ))}
            </div>
        );
    }
    if (widget.status === 'error') return <CardError message={widget.error || d.chartError} onRetry={widget.reload} />;
    const totals = trendTotals(points);
    return (
        <div className="shrink-0 px-3 pb-3 pt-4">
            <p className="sr-only">{d.chartSummary(totals.enrolments, totals.completions)}</p>
            <TrendChart points={points} />
        </div>
    );
}

export function TopCourses({ widget, titleId }) {
    const rows = topCourseRows(widget.data?.topCourses);
    let body;
    if (widget.status === 'loading') body = <SkeletonRows rows={5} />;
    else if (widget.status === 'error') body = <CardError message={widget.error || d.loadError} onRetry={widget.reload} />;
    else if (!rows.length) body = <CardEmpty>{d.topEmpty}</CardEmpty>;
    else {
        body = (
            <ol className="m-0 list-none p-0">
                {rows.map((row, i) => (
                    <li key={row.id} aria-label={d.topLabel(row.title, row.enrolments)} className="flex min-h-14 items-center gap-3 border-b border-line-subtle px-5 py-2.5 last:border-b-0">
                        <span aria-hidden="true" className="w-4 shrink-0 text-body-sm text-ink-3 tabular-nums">{i + 1}</span>
                        <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <span className="truncate text-body-sm font-medium text-ink">{row.title}</span>
                            <span className="h-1.5 w-full overflow-hidden rounded-pill bg-muted">
                                <span className="block h-full rounded-pill bg-brand" style={{ width: `${row.share}%` }} />
                            </span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-body-sm font-semibold text-ink tabular-nums">{row.enrolments.toLocaleString('th-TH')}</span>
                    </li>
                ))}
            </ol>
        );
    }
    return (
        <Card title={d.topTitle} titleId={titleId}>
            {body}
        </Card>
    );
}

/**
 * Admin home (Figma admin v2 V2.1 530:61104, states D0.2 294:14103). Every
 * number comes from an API; each card loads, fails and retries on its own.
 * Not shown, because no API serves them yet (reported): KPI deltas and the
 * list of pending approvals (the count links to the enrolment page instead).
 */
export default function AdminDashboard({ user, initialRange }) {
    const session = useSessionGuard();
    const { check } = session;
    const [range, setRange] = useRange(initialRange);
    const [now, setNow] = useState(null);

    const dash = useWidget(() => getDashboard(range), { check, key: range });
    const stats = useWidget(() => getStats(), { check });
    const activity = useWidget(() => getActivity(), { check });
    const transcripts = useWidget(
        useCallback(
            () =>
                getFailedTranscripts().then(async (jobs) => {
                    if (!jobs.ok || !Array.isArray(jobs.data) || jobs.data.length === 0) return jobs;
                    const media = await getMediaItems();
                    const titles = new Map((media.ok && Array.isArray(media.data?.items) ? media.data.items : []).map((item) => [num(item.id), item.title]));
                    return { ...jobs, data: failedTranscripts(jobs.data, titles) };
                }),
            [],
        ),
        { check },
    );

    useEffect(() => {
        const id = setTimeout(() => setNow(new Date()), 0);
        return () => clearTimeout(id);
    }, [activity.data]);

    const kpis = dash.data?.kpis || {};
    const totals = stats.data?.totals || {};
    const fmt = (value) => num(value).toLocaleString('th-TH');
    const pending = num(totals.pendingEnrollmentApprovals);
    const failed = transcripts.status === 'ready' ? (Array.isArray(transcripts.data) ? transcripts.data : []) : [];
    const acts = activityRows(activity.data?.items);

    return (
        <AdminShell user={user} title={d.pageTitle} actions={<RangeSelect value={range} onChange={setRange} />}>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <KpiTile label={d.kpiActive} value={fmt(kpis.activeLearners)} loading={dash.status === 'loading'} error={dash.status === 'error'} />
                <KpiTile label={d.kpiOpenCourses} value={fmt(totals.publicCourses)} loading={stats.status === 'loading'} error={stats.status === 'error'} />
                <KpiTile
                    label={d.kpiPending}
                    value={fmt(pending)}
                    loading={stats.status === 'loading'}
                    error={stats.status === 'error'}
                    note={pending > 0 ? <span className="text-caption font-medium text-warn-ink">{d.kpiPendingNote}</span> : null}
                    link={
                        <Link href={ROUTES.enrolment} className="inline-flex w-fit items-center gap-1 rounded-tag text-body-sm font-medium text-brand-strong ui-hover:underline">
                            {d.kpiPendingLink}
                            <ArrowRight aria-hidden="true" size={16} />
                        </Link>
                    }
                />
                <KpiTile label={d.kpiCompletions} value={fmt(kpis.completions)} loading={dash.status === 'loading'} error={dash.status === 'error'} />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                <Card title={d.chartTitle} titleId="trend-title" extra={<Legend />}>
                    <TrendBody widget={dash} />
                </Card>
                <Card title={d.summaryTitle} titleId="summary-title">
                    {dash.status === 'loading' ? (
                        <SkeletonRows rows={4} />
                    ) : dash.status === 'error' ? (
                        <CardError message={dash.error || d.loadError} onRetry={dash.reload} />
                    ) : (
                        <dl className="m-0 grid grid-cols-2 gap-px bg-line-subtle">
                            {[
                                [d.summaryEnrolments, fmt(kpis.enrolments)],
                                [d.summaryCertificates, fmt(kpis.certificates)],
                                [d.summaryScore, num(kpis.averageScore).toLocaleString('th-TH', { maximumFractionDigits: 1 })],
                                [d.summaryMinutes, d.minutes(num(kpis.learningMinutes))],
                            ].map(([label, value]) => (
                                <div key={label} className="flex flex-col gap-1 bg-surface px-5 py-4">
                                    <dt className="text-body-sm text-ink-2">{label}</dt>
                                    <dd className="m-0 text-h4 text-ink tabular-nums">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.85fr)]">
                <Card
                    title={d.activityTitle}
                    titleId="activity-title"
                    footer={
                        <Link href={ROUTES.audit} className={cx(buttonClasses({ variant: 'secondary', size: 'sm' }))}>
                            <ArrowRight aria-hidden="true" size={16} />
                            {d.activityAll}
                        </Link>
                    }
                >
                    {activity.status === 'loading' ? (
                        <SkeletonRows rows={5} avatar />
                    ) : activity.status === 'error' ? (
                        <CardError message={activity.error || d.activityError} onRetry={activity.reload} />
                    ) : acts.length === 0 ? (
                        <CardEmpty>{d.activityEmpty}</CardEmpty>
                    ) : (
                        <ul className="m-0 list-none p-0">
                            {acts.map((row) => {
                                const Icon = ACTIVITY_ICON[row.entity] || FileText;
                                return (
                                    <li key={row.id} className="flex min-h-14 items-center gap-3 border-b border-line-subtle px-5 py-2 last:border-b-0">
                                        <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control-sm bg-muted text-ink-icon">
                                            <Icon size={16} />
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-body-sm text-ink">{row.text}</span>
                                        <span className="shrink-0 text-caption text-ink-3 tabular-nums">{now ? agoText(row.at, now) : ''}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Card>

                <TopCourses widget={dash} titleId="top-title" />

                <Card
                    title={d.transcriptTitle}
                    titleId="transcript-title"
                    extra={failed.length ? <StatusPill tone="danger" icon={CircleX}>{d.transcriptCount(failed.length)}</StatusPill> : null}
                    footer={
                        <Link href={ROUTES.transcripts} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                            <ArrowRight aria-hidden="true" size={16} />
                            {d.transcriptQueue}
                        </Link>
                    }
                >
                    {transcripts.status === 'loading' ? (
                        <SkeletonRows rows={3} tall />
                    ) : transcripts.status === 'error' ? (
                        <CardError message={transcripts.error || d.transcriptError} onRetry={transcripts.reload} />
                    ) : failed.length === 0 ? (
                        <CardEmpty>{d.transcriptEmpty}</CardEmpty>
                    ) : (
                        <ul className="m-0 list-none p-0">
                            {failed.slice(0, 3).map((row) => (
                                <li key={row.id} className="flex flex-col gap-0.5 border-b border-line-subtle px-5 py-3 last:border-b-0">
                                    <span className="truncate text-body-sm font-medium text-ink">{row.title}</span>
                                    <span className="text-caption text-danger-ink">{row.reason}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>
            {session.dialog}
        </AdminShell>
    );
}
