'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Check, RotateCcw, Search, ShieldCheck, UserMinus, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, ConfirmDialog, DataTable, Field, Input, Pagination, ProgressBar, Select, StatusPill, Textarea, useToast } from '@/components/ui';
import CourseHeader from './CourseHeader';
import QrPanel from './QrPanel';
import { cancelEnrollment, getRound, listLearnersPage, resetResult, runSequential, setEnrollmentStatus } from './api';
import { ACTION_APPLIES, ACTION_STATUS, LEARNER_STATUS_META, relativeThai } from './model';
import { r } from './strings';

const PAGE_SIZE = 25;
const POLL_MS = 10_000;
const STATUS_ORDER = ['pending', 'not_started', 'learning', 'completed', 'failed', 'suspended', 'rejected', 'cancelled'];
const ACTION_ICON = { approve: Check, reject: X, suspend: Ban, restore: ShieldCheck, remove: UserMinus };

export function LearnerStatusPill({ status }) {
    const meta = LEARNER_STATUS_META[status] || LEARNER_STATUS_META.not_started;
    return <StatusPill tone={meta.tone}>{r.learnerStatus[status] || r.learnerStatus.not_started}</StatusPill>;
}

const thaiError = (res, fallback) => (res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : fallback);
const learnerName = (row) => row.user?.name || row.user?.username || `#${row.userId}`;
// The course's instructor may approve or reject pending requests; the rest is admin work.
const INSTRUCTOR_KINDS = new Set(['approve', 'reject']);
const REASON_KINDS = new Set(['reject', 'suspend']);
const REASON_MAX = 500;
const scoreText = (value) => (value === null || value === undefined ? '—' : r.score(Math.round(Number(value) * 100) / 100));

/**
 * Learners of one round (Figma L-B4.1 – L-B4.3): status, progress, last
 * activity; bulk approve / reject / suspend / restore / remove (admin API);
 * exam result reset (EXAM courses); the enrolment QR card. Refreshes every
 * 10 s while the tab is visible (spec: "the UI can poll every 10 s").
 */
export default function RoundLearners({ user, course, roundId, listHref }) {
    const toast = useToast();
    const courseId = String(course.id);
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const isExam = course.authoringType === 'EXAM';

    const [round, setRound] = useState(null);
    const [state, setState] = useState({ status: 'loading', rows: [], total: 0, error: null });
    const [searchText, setSearchText] = useState('');
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { kind, rows, clear } | { kind: 'reset', row }
    const [reason, setReason] = useState({ text: '', error: null });
    const [resetPick, setResetPick] = useState({ round: true, pre: false, post: false });
    const seq = useRef(0);

    const apply = useCallback((id, res, silent) => {
        if (id !== seq.current) return;
        if (!res.ok) {
            // A failed background refresh keeps what is on screen.
            if (!silent) setState({ status: 'error', rows: [], total: 0, error: res.error?.message || null });
            return;
        }
        setState({ status: 'ready', rows: res.data?.learners || [], total: Number(res.data?.total || 0), error: null });
    }, []);

    const fetchPage = useCallback(
        (silent = false) => {
            seq.current += 1;
            const id = seq.current;
            return listLearnersPage(courseId, roundId, page, PAGE_SIZE, { q, status }).then((res) => apply(id, res, silent));
        },
        [courseId, roundId, page, q, status, apply],
    );

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchPage();
    }, [fetchPage]);

    useEffect(() => {
        getRound(courseId, roundId).then((res) => res.ok && setRound(res.data?.round || null));
    }, [courseId, roundId]);

    useEffect(() => {
        fetchPage();
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') fetchPage(true);
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [fetchPage]);

    useEffect(() => {
        const timer = setTimeout(() => {
            const next = searchText.trim().slice(0, 100);
            if (next === q) return;
            setQ(next);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchText, q]);

    const rows = state.rows;
    const byId = useMemo(() => new Map(state.rows.map((row) => [String(row.enrollmentId), row])), [state.rows]);
    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);
    const allowed = (kind) => isAdmin || INSTRUCTOR_KINDS.has(kind);
    const openDialog = (next) => {
        setReason({ text: '', error: null });
        setDialog(next);
    };

    const statusOptions = [{ value: '', label: r.filterAll }, ...STATUS_ORDER.map((s) => ({ value: s, label: r.learnerStatus[s] }))];

    async function runAction(current) {
        const kind = current?.kind;
        const eligible = (current?.rows || []).filter(ACTION_APPLIES[kind]);
        const why = reason.text.trim();
        if (kind === 'reject' && !why) {
            setReason((prev) => ({ ...prev, error: r.reasonRequired }));
            return;
        }
        let done = 0;
        let failed = 0;
        let message = null;
        if (kind === 'remove') {
            const results = await runSequential(eligible, (row) => cancelEnrollment(row.enrollmentId));
            done = results.filter((x) => x.result.ok).length;
            const bad = results.filter((x) => !x.result.ok);
            failed = bad.length;
            message = bad[0] ? thaiError(bad[0].result, bad[0].result.error?.message) : null;
        } else if (eligible.length) {
            const res = await setEnrollmentStatus(
                eligible.map((row) => Number(row.enrollmentId)),
                ACTION_STATUS[kind],
                REASON_KINDS.has(kind) ? why || undefined : undefined,
            );
            if (res.ok) done = Number(res.data?.updated ?? eligible.length);
            else {
                failed = eligible.length;
                message = thaiError(res, r.failed);
            }
        }
        if (done) toast.success(r.done[kind](done));
        if (failed) toast.error(message ? `${r.partFailed(failed)}: ${message}` : r.partFailed(failed));
        current?.clear?.();
        setDialog(null);
        fetchPage();
    }

    async function runReset(current) {
        const row = current?.row;
        if (!row) return;
        const sets = [];
        if (resetPick.round && round?.examConfig?.examSetId) sets.push(Number(round.examConfig.examSetId));
        if (resetPick.pre && course.preTestConfig?.examSetId) sets.push(Number(course.preTestConfig.examSetId));
        if (resetPick.post && course.postTestConfig?.examSetId) sets.push(Number(course.postTestConfig.examSetId));
        const results = await runSequential([...new Set(sets)], (examSetId) => resetResult(courseId, roundId, Number(row.enrollmentId), examSetId));
        const bad = results.find((x) => !x.result.ok);
        setDialog(null);
        if (bad) toast.error(thaiError(bad.result, r.failed));
        else toast.success(r.resetDone);
        fetchPage();
    }

    const reasonFor = (kind) => (allowed(kind) ? undefined : r.adminOnly);
    const bulkActions = ['approve', 'reject', 'suspend', 'restore', 'remove'].map((kind) => ({
        key: kind,
        label: { approve: r.actApprove, reject: r.actReject, suspend: r.actSuspend, restore: r.actRestore, remove: r.actRemove }[kind],
        icon: ACTION_ICON[kind],
        tone: kind === 'remove' ? 'danger' : undefined,
        disabled: (ids) => !allowed(kind) || !pick(ids).some(ACTION_APPLIES[kind]),
        onClick: (ids, { clear }) => openDialog({ kind, rows: pick(ids), clear }),
    }));

    const rowMenu = (row) => {
        const items = [];
        if (ACTION_APPLIES.approve(row)) {
            items.push({ label: r.actApprove, icon: Check, onSelect: () => openDialog({ kind: 'approve', rows: [row] }) });
            items.push({ label: r.actReject, icon: X, onSelect: () => openDialog({ kind: 'reject', rows: [row] }) });
        }
        if (ACTION_APPLIES.restore(row)) items.push({ label: r.actRestore, icon: ShieldCheck, disabled: !isAdmin, reason: reasonFor('restore'), onSelect: () => openDialog({ kind: 'restore', rows: [row] }) });
        else if (ACTION_APPLIES.suspend(row)) items.push({ label: r.actSuspend, icon: Ban, disabled: !isAdmin, reason: reasonFor('suspend'), onSelect: () => openDialog({ kind: 'suspend', rows: [row] }) });
        if (isExam) {
            items.push({
                label: r.actReset,
                icon: RotateCcw,
                tone: 'danger',
                onSelect: () => {
                    setResetPick({ round: Boolean(round?.examConfig?.examSetId), pre: false, post: false });
                    setDialog({ kind: 'reset', row });
                },
            });
        }
        if (ACTION_APPLIES.remove(row)) {
            if (items.length) items.push({ type: 'separator' });
            items.push({ label: r.actRemove, icon: UserMinus, tone: 'danger', disabled: !isAdmin, reason: reasonFor('remove'), onSelect: () => openDialog({ kind: 'remove', rows: [row] }) });
        }
        return items.length ? items : [{ label: r.actSuspend, icon: Ban, disabled: true, reason: r.learnerStatus[row.status], onSelect: () => {} }];
    };

    const allColumns = [
        {
            key: 'learner',
            header: r.colLearner,
            role: 'primary',
            width: '34%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-medium text-ink">{learnerName(row)}</span>
                    {row.user?.username && row.user?.name ? <span className="truncate text-caption text-ink-3">{row.user.username}</span> : null}
                </div>
            ),
        },
        { key: 'status', header: r.colStatus, role: 'status', width: '18%', cell: (row) => <LearnerStatusPill status={row.status} /> },
        ...(isExam ? [{ key: 'score', header: r.colScore, width: '18%', cell: (row) => <span className="text-body text-ink tabular-nums">{scoreText(row.scores?.exam)}</span> }] : []),
        ...(course.preTestConfig?.examSetId ? [{ key: 'pre', header: r.colPreTest, width: '12%', cell: (row) => <span className="text-body text-ink tabular-nums">{scoreText(row.scores?.preTest)}</span> }] : []),
        ...(course.postTestConfig?.examSetId ? [{ key: 'post', header: r.colPostTest, width: '12%', cell: (row) => <span className="text-body text-ink tabular-nums">{scoreText(row.scores?.postTest)}</span> }] : []),
        {
            key: 'progress',
            header: r.colProgress,
            width: '26%',
            cell: (row) => (
                <div className="flex items-center gap-3">
                    <ProgressBar
                        value={row.progress}
                        label={`${r.colProgress} ${learnerName(row)}`}
                        className="max-w-[120px]"
                        tone={row.status === 'completed' ? 'success' : row.status === 'failed' ? 'danger' : 'brand'}
                    />
                    <span className="w-11 shrink-0 text-right text-body text-ink-2 tabular-nums">{`${Math.round(row.progress)}%`}</span>
                </div>
            ),
        },
        { key: 'activity', header: r.colActivity, width: '22%', cell: (row) => <span className="text-body text-ink-2">{relativeThai(row.lastActivityAt)}</span> },
    ];
    const columns = isExam ? allColumns.filter((column) => column.key !== 'progress') : allColumns;

    const kind = dialog?.kind;
    const dialogRows = dialog?.rows || [];
    const eligible = kind && kind !== 'reset' ? dialogRows.filter(ACTION_APPLIES[kind]) : [];
    const roundLabel = round ? `${round.code} · ${round.name}` : '';
    const resetRow = kind === 'reset' ? dialog.row : null;
    const resetAny = (resetPick.round && round?.examConfig?.examSetId) || (resetPick.pre && course.preTestConfig?.examSetId) || (resetPick.post && course.postTestConfig?.examSetId);

    return (
        <AdminShell user={user} activeHref="/admin-dashboard/learn/course" title={r.learnersTitle} breadcrumb={<Breadcrumb items={[{ label: r.breadcrumbRounds, href: listHref }]} />}>
            <CourseHeader code={round?.code || course.courseCode} title={round?.name || course.title} type={course.authoringType} showStatus={false} loading={!round && state.status === 'loading'} />

            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_316px]">
                <div className="flex min-w-0 flex-col gap-3">
                    <DataTable
                        toolbar={
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center w-full min-w-0">
                                <div className="w-full sm:max-w-[354px]">
                                    <Input
                                        type="search"
                                        leadingIcon={Search}
                                        aria-label={r.searchLabel}
                                        placeholder={r.searchPlaceholder}
                                        value={searchText}
                                        maxLength={100}
                                        onChange={(e) => setSearchText(e.target.value)}
                                    />
                                </div>
                                <div className="sm:w-auto sm:min-w-[136px]">
                                    <Select
                                        aria-label={r.colStatus}
                                        prefix={r.filterStatus}
                                        options={statusOptions}
                                        value={status}
                                        onChange={(v) => {
                                            setStatus(v);
                                            setPage(1);
                                        }}
                                    />
                                </div>
                                <span className="inline-flex items-center gap-1.5 self-start rounded-pill bg-success-soft px-2.5 py-1 text-caption font-medium text-success-ink sm:ml-auto sm:self-center">
                                    <span aria-hidden="true" className="size-2 rounded-pill bg-success" />
                                    {r.live}
                                </span>
                            </div>
                        }
                        label={r.learnersTable}
                        columns={columns}
                        rows={rows}
                        getRowId={(row) => String(row.enrollmentId)}
                        rowLabel={learnerName}
                        status={state.status}
                        errorTitle={r.learnersError}
                        errorMessage={state.error}
                        onRetry={load}
                        isFiltered={Boolean(q || status)}
                        emptyTitle={r.learnersEmpty}
                        noResultsTitle={r.learnersNoResults(q)}
                        noResultsAction={
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                    setSearchText('');
                                    setQ('');
                                    setStatus('');
                                    setPage(1);
                                }}
                            >
                                {r.clearFilters}
                            </Button>
                        }
                        selectable
                        bulkActions={bulkActions}
                        resetKey={`${q}|${status}|${page}`}
                        rowMenu={rowMenu}
                        footer={state.status === 'ready' && state.total > 0 ? <Pagination page={page} pageSize={PAGE_SIZE} total={state.total} unit={r.learnersUnit} onPageChange={setPage} /> : null}
                    />
                </div>
                <QrPanel courseId={courseId} roundId={roundId} roundCode={round?.code} roundLabel={roundLabel} />
            </div>

            <ConfirmDialog
                open={Boolean(kind) && kind !== 'reset'}
                tone={kind === 'remove' || kind === 'reject' || kind === 'suspend' ? 'danger' : 'default'}
                icon={ACTION_ICON[kind]}
                title={kind && kind !== 'reset' ? r.confirmTitle[kind](eligible.length) : ''}
                details={[
                    { label: r.detailRound, value: roundLabel || course.title },
                    { label: r.detailLearners, value: eligible.length === 1 ? learnerName(eligible[0]) : r.learnersCount(eligible.length) },
                    ...(eligible.length < dialogRows.length ? [{ label: r.detailSkipped, value: r.skipped(dialogRows.length - eligible.length) }] : []),
                ]}
                warning={r.warn[kind]}
                confirmLabel={kind && kind !== 'reset' ? r.confirmLabel[kind](eligible.length) : ''}
                onCancel={() => setDialog(null)}
                onConfirm={() => runAction(dialog)}
            >
                {REASON_KINDS.has(kind) ? (
                    <Field label={r.reasonLabel} required={kind === 'reject'} error={reason.error}>
                        <Textarea
                            // The check is ours (Thai message), not the browser's.
                            required={false}
                            rows={3}
                            maxLength={REASON_MAX}
                            value={reason.text}
                            onChange={(event) => setReason({ text: event.target.value, error: null })}
                        />
                    </Field>
                ) : null}
            </ConfirmDialog>

            <ConfirmDialog
                open={kind === 'reset'}
                tone="danger"
                icon={RotateCcw}
                title={resetRow ? r.resetTitle(learnerName(resetRow)) : ''}
                details={[{ label: r.detailRound, value: roundLabel }]}
                warning={r.resetWarning}
                confirmLabel={r.resetConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => (resetAny ? runReset(dialog) : undefined)}
            >
                <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
                    <legend className="mb-2 p-0 text-body-sm font-medium text-ink">{r.resetPick}</legend>
                    <Checkbox label={r.resetRoundExam} checked={resetPick.round} disabled={!round?.examConfig?.examSetId} onChange={(e) => setResetPick((p) => ({ ...p, round: e.target.checked }))} />
                    <Checkbox label={r.resetPreTest} checked={resetPick.pre} disabled={!course.preTestConfig?.examSetId} onChange={(e) => setResetPick((p) => ({ ...p, pre: e.target.checked }))} />
                    <Checkbox label={r.resetPostTest} checked={resetPick.post} disabled={!course.postTestConfig?.examSetId} onChange={(e) => setResetPick((p) => ({ ...p, post: e.target.checked }))} />
                </fieldset>
            </ConfirmDialog>
        </AdminShell>
    );
}
