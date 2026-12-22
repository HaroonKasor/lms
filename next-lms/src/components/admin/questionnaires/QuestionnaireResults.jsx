'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Pencil } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Breadcrumb, ErrorState, Skeleton, buttonClasses, formatThaiDate } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, getQuestionnaire, getResults } from './api';
import { choiceRows, scaleRows } from './model';
import { q } from './strings';

function Bar({ share, tone = 'brand' }) {
    return (
        <span aria-hidden="true" className="h-2 min-w-0 flex-1 overflow-hidden rounded-pill bg-muted">
            <span className={tone === 'success' ? 'block h-full rounded-pill bg-success' : 'block h-full rounded-pill bg-brand'} style={{ width: `${share}%` }} />
        </span>
    );
}

function ScaleResult({ row }) {
    const { rows, total } = scaleRows(row.counts);
    const avg = Number(row.average) || 0;
    return (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-8">
            <div className="flex shrink-0 flex-col gap-1 sm:w-32">
                <span className="text-body-sm text-ink-2">{q.average}</span>
                <span className="text-h2 text-ink tabular-nums">{avg.toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
                <span className="text-caption text-ink-3">{q.responsesOf(total)}</span>
            </div>
            <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-2 p-0">
                {rows.map((r) => (
                    <li key={r.score} aria-label={q.scoreRow(r.score, r.count)} className="flex items-center gap-3 text-body-sm">
                        <span aria-hidden="true" className="w-3 text-right text-ink tabular-nums">{r.score}</span>
                        <Bar share={r.share} />
                        <span aria-hidden="true" className="w-16 text-right text-ink-2 tabular-nums">{r.count.toLocaleString('th-TH')} ({r.share}%)</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function ChoiceResult({ row }) {
    const { rows, total } = choiceRows(row.counts);
    return (
        <div className="flex flex-col gap-3">
            <span className="text-caption text-ink-3">{q.responsesOf(total)}</span>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {rows.map((r) => (
                    <li key={r.id} aria-label={q.optionRow(r.label, r.count, r.share)} className="grid grid-cols-1 gap-1 text-body-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_4.5rem] sm:items-center sm:gap-3">
                        <span aria-hidden="true" className="min-w-0 break-words text-ink">{r.label}</span>
                        <Bar share={r.share} tone="success" />
                        <span aria-hidden="true" className="text-ink-2 tabular-nums sm:text-right">{r.count.toLocaleString('th-TH')} ({r.share}%)</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function TextResult({ row }) {
    const answers = Array.isArray(row.answers) ? row.answers : [];
    if (!answers.length) return <p className="m-0 text-body text-ink-2">{q.textEmpty}</p>;
    return (
        <div className="flex flex-col gap-2">
            <span className="text-caption text-ink-3">{q.textLatest(answers.length)}</span>
            <ul className="m-0 flex list-none flex-col p-0">
                {answers.map((answer, i) => (
                    <li key={`${answer.submittedAt}-${i}`} className="flex flex-col gap-0.5 border-t border-line-subtle py-2.5 first:border-t-0">
                        <span className="whitespace-pre-line break-words text-body text-ink">{answer.text}</span>
                        <span className="text-caption text-ink-3 tabular-nums">{formatThaiDate(answer.submittedAt)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * Questionnaire results (not drawn in Figma; built from the results API and
 * the admin card language): SCALE average + 5→1 distribution, CHOICE counts,
 * the latest 50 TEXT answers. The API returns no learner identity.
 */
export default function QuestionnaireResults({ user, questionnaireId }) {
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', title: '', rows: [], error: null });
    const seq = useRef(0);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([getQuestionnaire(questionnaireId), getResults(questionnaireId)]).then(([one, results]) => {
            if (mine !== seq.current) return;
            if (check(one) || check(results)) {
                setState({ status: 'error', title: '', rows: [], error: null });
                return;
            }
            if (one.status === 404 || results.status === 404) {
                setState({ status: 'notFound', title: '', rows: [], error: null });
                return;
            }
            if (!one.ok || !results.ok) {
                setState({ status: 'error', title: '', rows: [], error: (one.ok ? results : one).error?.message || null });
                return;
            }
            setState({ status: 'ready', title: one.data?.questionnaire?.title || '', rows: Array.isArray(results.data?.questions) ? results.data.questions : [], error: null });
        });
    }, [questionnaireId, check]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const empty = state.status === 'ready' && state.rows.every((row) => {
        if (row.type === 'TEXT') return !(row.answers || []).length;
        if (row.type === 'CHOICE') return choiceRows(row.counts).total === 0;
        return scaleRows(row.counts).total === 0;
    });

    let body;
    if (state.status === 'loading') {
        body = (
            <div aria-busy="true" className="flex flex-col gap-4">
                <Skeleton height={160} className="rounded-card" />
                <Skeleton height={160} className="rounded-card" />
            </div>
        );
    } else if (state.status === 'error') {
        body = (
            <div className="rounded-card border border-line bg-surface">
                <ErrorState title={q.resultsLoadError} message={state.error} onRetry={() => { setState((p) => ({ ...p, status: 'loading' })); fetchAll(); }} retryLabel={q.retry} />
            </div>
        );
    } else if (state.status === 'notFound') {
        body = <p className="m-0 rounded-card border border-line bg-surface p-6 text-body text-ink">{q.notFound}</p>;
    } else if (empty) {
        body = <p className="m-0 rounded-card border border-line bg-surface px-6 py-12 text-center text-body text-ink-2">{q.resultsEmpty}</p>;
    } else {
        body = (
            <ol className="m-0 flex list-none flex-col gap-4 p-0">
                {state.rows.map((row, i) => (
                    <li key={row.questionId} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs max-sm:p-4">
                        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                            <h2 className="m-0 min-w-0 flex-1 text-body-lg font-semibold text-ink">
                                {i + 1}. {row.questionText}
                            </h2>
                            <Badge>{q.type[row.type] || row.type}</Badge>
                        </div>
                        {row.type === 'SCALE' ? <ScaleResult row={row} /> : row.type === 'CHOICE' ? <ChoiceResult row={row} /> : <TextResult row={row} />}
                    </li>
                ))}
            </ol>
        );
    }

    return (
        <AdminShell
            user={user}
            activeHref={ROUTES.list}
            breadcrumb={<Breadcrumb items={[{ label: q.back, href: ROUTES.list }]} />}
            title={state.title ? q.resultsTitle(state.title) : q.menuResults}
            actions={
                state.status === 'ready' ? (
                    <Link href={ROUTES.edit(questionnaireId)} className={buttonClasses({ variant: 'secondary' })}>
                        <Pencil aria-hidden="true" size={18} />
                        {q.menuEdit}
                    </Link>
                ) : null
            }
        >
            {body}
            {session.dialog}
        </AdminShell>
    );
}
