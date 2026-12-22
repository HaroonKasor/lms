'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';
import { EmptyState, ErrorState, ProgressBar, StatusPill, buttonClasses, formatMinutes, formatThaiDate } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { cx } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { r } from './strings';

const STATUS = {
    COMPLETED: { tone: 'success', label: r.statusCompleted },
    LEARNING: { tone: 'info', label: r.statusLearning },
    IN_PROGRESS: { tone: 'info', label: r.statusLearning },
    APPROVED: { tone: 'info', label: r.statusLearning },
    PENDING: { tone: 'warning', label: r.statusPending },
    SUSPENDED: { tone: 'danger', label: r.statusSuspended },
    REJECTED: { tone: 'neutral', label: r.statusRejected },
    CANCELLED: { tone: 'neutral', label: r.statusCancelled },
    FAILED: { tone: 'neutral', label: r.statusCancelled },
};
export function statusOf(value) {
    return STATUS[String(value || '').toUpperCase()] || { tone: 'neutral', label: r.statusOther };
}

const percent = (value) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
const minutesOrNull = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.round(Number(value))));

/**
 * GET /api/me/results → table rows and totals (docs/specs/phase2-learner.md).
 * Every number is the API's: a score or time it cannot measure stays null
 * and is drawn as "–", never as an estimate.
 */
export function buildResults(body) {
    const rows = (Array.isArray(body?.courses) ? body.courses : [])
        .filter((course) => Number(course?.courseId) > 0)
        .map((course) => ({
            key: Number(course.enrollmentId) || Number(course.courseId),
            id: Number(course.courseId),
            name: String(course.title || ''),
            status: statusOf(course.status),
            progress: percent(course.progressPercent),
            score: course.scorePercent === null || course.scorePercent === undefined || !Number.isFinite(Number(course.scorePercent)) ? null : percent(course.scorePercent),
            completedAt: course.completedAt || null,
            minutes: minutesOrNull(course.studyMinutes),
        }));
    const totals = body?.totals || {};
    const totalFromApi = minutesOrNull(totals.studyMinutes);
    return {
        rows,
        totalMinutes: totalFromApi ?? rows.reduce((sum, row) => sum + (row.minutes || 0), 0),
        minutesComplete: totals.studyMinutesComplete === true,
        completed: Number.isFinite(Number(totals.completed)) ? Number(totals.completed) : rows.filter((row) => row.status.tone === 'success').length,
        learning: Number.isFinite(Number(totals.inProgress)) ? Number(totals.inProgress) : 0,
    };
}

/** L5.2 learning results (282:1267): totals, per-course table, total study time. */
export default function ResultsView({ fetcher = apiFetch }) {
    const [state, setState] = useState({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let alive = true;
        fetcher('/api/me/results').then((result) => {
            if (!alive) return;
            if (!result.ok) setState({ status: 'error', message: result.error?.message });
            else setState({ status: 'ready', ...buildResults(result.data) });
        });
        return () => {
            alive = false;
        };
    }, [fetcher, attempt]);

    const retry = () => {
        setState({ status: 'loading' });
        setAttempt((x) => x + 1);
    };

    const total = state.status === 'ready' ? formatMinutes(state.totalMinutes) || r.zeroTime : '';

    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:pb-[88px] sm:pt-10')}>
                <h1 className="m-0 text-h2 text-ink">{r.title}</h1>
                {state.status === 'loading' ? (
                    <ResultsSkeleton />
                ) : state.status === 'error' ? (
                    <ErrorState title={r.error} message={state.message} onRetry={retry} retryLabel={r.retry} />
                ) : state.rows.length === 0 ? (
                    <EmptyState
                        icon={BarChart3}
                        title={r.empty}
                        className="rounded-panel border border-line bg-surface py-14"
                        action={
                            <Link href="/courses" className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                                {r.browse}
                            </Link>
                        }
                    />
                ) : (
                    <>
                        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                            <Stat label={r.totalTime} value={total} highlight />
                            <Stat label={r.completed} value={r.courses(state.completed)} />
                            <Stat label={r.learning} value={r.courses(state.learning)} />
                        </dl>
                        <ResultsTable rows={state.rows} total={total} />
                    </>
                )}
            </div>
        </div>
    );
}

function Stat({ label, value, highlight = false }) {
    return (
        <div className={cx('flex flex-col gap-1 rounded-panel border px-5 py-4', highlight ? 'border-brand-line bg-brand-soft' : 'border-line bg-surface')}>
            <dt className="text-caption text-ink-2">{label}</dt>
            <dd className={cx('m-0 text-h3 tabular-nums', highlight ? 'text-brand-strong' : 'text-ink')}>{value}</dd>
        </div>
    );
}

const COLS = ['w-[34%]', 'w-[13%]', 'w-[19%]', 'w-[9%]', 'w-[13%]', 'w-[12%]'];

function ResultsTable({ rows, total }) {
    const minutesText = (m) => (m == null ? '–' : formatMinutes(m) || r.zeroTime);
    return (
        <div className="overflow-hidden rounded-panel border border-line bg-surface">
            {/* Wide screens: a table with a total row. */}
            <table className="hidden w-full table-fixed border-collapse text-body md:table">
                <caption className="sr-only">{r.tableCaption}</caption>
                <thead>
                    <tr className="border-b border-line-subtle text-left text-caption text-ink-2">
                        {[r.colCourse, r.colStatus, r.colProgress, r.colScore, r.colCompleted, r.colHours].map((label, i) => (
                            <th key={label} scope="col" className={cx('px-4 py-3 font-medium', COLS[i], i >= 3 && i !== 4 && 'text-right')}>
                                {label}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.key} className="border-b border-line-subtle last:border-b-0">
                            <th scope="row" className="break-words px-4 py-3.5 text-left font-medium text-ink">
                                {row.name}
                            </th>
                            <td className="px-4 py-3.5">
                                <StatusPill tone={row.status.tone}>{row.status.label}</StatusPill>
                            </td>
                            <td className="px-4 py-3.5">
                                <span className="flex items-center gap-2">
                                    <ProgressBar value={row.progress} label={r.progressOf(row.name)} tone={row.progress >= 100 ? 'success' : 'brand'} className="max-w-[120px]" />
                                    <span className="text-caption text-ink-2 tabular-nums">{row.progress}%</span>
                                </span>
                            </td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-ink">{row.score == null ? '–' : `${row.score}%`}</td>
                            <td className="px-4 py-3.5 text-ink-2">{row.completedAt ? formatThaiDate(row.completedAt) : '–'}</td>
                            <td className="px-4 py-3.5 text-right tabular-nums text-ink">{minutesText(row.minutes)}</td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr className="border-t border-line bg-subtle">
                        <th scope="row" colSpan={5} className="px-4 py-3.5 text-left font-semibold text-ink">
                            {r.totalRow}
                        </th>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-ink">{total}</td>
                    </tr>
                </tfoot>
            </table>

            {/* Phones: one card per course, status top right (ui rules §8). */}
            <ul className="m-0 list-none p-0 md:hidden">
                {rows.map((row) => (
                    <li key={row.key} className="flex flex-col gap-2.5 border-b border-line-subtle px-4 py-4">
                        <div className="flex items-start justify-between gap-3">
                            <p className="m-0 min-w-0 break-words text-body font-medium text-ink">{row.name}</p>
                            <StatusPill tone={row.status.tone}>{row.status.label}</StatusPill>
                        </div>
                        <span className="flex items-center gap-2">
                            <ProgressBar value={row.progress} label={r.progressOf(row.name)} tone={row.progress >= 100 ? 'success' : 'brand'} className="flex-1" />
                            <span className="text-caption text-ink-2 tabular-nums">{row.progress}%</span>
                        </span>
                        <dl className="m-0 grid grid-cols-3 gap-2 text-caption">
                            <div>
                                <dt className="text-ink-3">{r.colScore}</dt>
                                <dd className="m-0 tabular-nums text-ink">{row.score == null ? '–' : `${row.score}%`}</dd>
                            </div>
                            <div>
                                <dt className="text-ink-3">{r.colCompleted}</dt>
                                <dd className="m-0 text-ink">{row.completedAt ? formatThaiDate(row.completedAt) : '–'}</dd>
                            </div>
                            <div>
                                <dt className="text-ink-3">{r.colHours}</dt>
                                <dd className="m-0 tabular-nums text-ink">{minutesText(row.minutes)}</dd>
                            </div>
                        </dl>
                    </li>
                ))}
                <li className="flex items-center justify-between bg-subtle px-4 py-3.5 text-body font-semibold text-ink">
                    <span>{r.totalRow}</span>
                    <span className="tabular-nums">{total}</span>
                </li>
            </ul>
        </div>
    );
}

function ResultsSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={r.loading} className="flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} height={84} rounded="rounded-panel" className="w-full" />
                ))}
            </div>
            <div className="overflow-hidden rounded-panel border border-line bg-surface">
                <div className="hidden grid-cols-[34%_13%_19%_9%_13%_12%] border-b border-line-subtle px-4 py-3 text-caption font-medium text-ink-2 md:grid">
                    {[r.colCourse, r.colStatus, r.colProgress, r.colScore, r.colCompleted, r.colHours].map((label) => (
                        <span key={label}>{label}</span>
                    ))}
                </div>
                {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="flex items-center gap-4 border-b border-line-subtle px-4 py-4 last:border-b-0">
                        <Skeleton width="30%" height={12} />
                        <Skeleton width={64} height={20} rounded="rounded-pill" />
                        <Skeleton width="18%" height={6} />
                        <Skeleton width={40} height={12} className="ml-auto" />
                    </div>
                ))}
            </div>
        </div>
    );
}
