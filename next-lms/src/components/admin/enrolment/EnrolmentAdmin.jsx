'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, CircleX, Search, UserPlus, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, Checkbox, ConfirmDialog, DataTable, Field, Input, Modal, Pagination, Select, Skeleton, StatusPill, Textarea, useToast } from '@/components/ui';
import { batchEnrolRound, cancelEnrollment, listEnrolmentCandidates, listEnrollmentsPage, runSequential, setEnrollmentStatus } from '@/components/admin/rounds/api';
import { shortThaiDate } from '@/components/admin/rounds/model';
import { LEGACY_META, batchRowFailure, enrolFailure, enrolQueryString, enrolServerFilters, parseEnrolQuery, skippedSummary, splitForAction, toEnrolRow } from './model';
import { e } from './strings';
import { roundLabel, useCoursePicker } from './useCoursePicker';

const PAGE_SIZE = 25;
const MAX_ENROL_AT_ONCE = 50;
const STATUSES = ['PENDING', 'APPROVED', 'LEARNING', 'COMPLETED', 'FAILED', 'SUSPENDED', 'REJECTED', 'CANCELLED'];

export function LegacyStatusPill({ status }) {
    return <StatusPill tone={(LEGACY_META[status] || LEGACY_META.CANCELLED).tone}>{e.status[status] || status}</StatusPill>;
}

const REASON_MAX = 500;
// Learners already in the course (any state but these) cannot be picked again.
const PICKABLE = new Set(['cancelled', 'rejected']);
const thaiError = (res) => (res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : e.failed);

/**
 * "ลงทะเบียนผู้เรียน": a round and up to 50 people picked from
 * GET /api/admin/courses/:id/enrolment-candidates (names and usernames, no
 * emails), enrolled in one call to the round batch API, so every round rule
 * (window, seats, groups, approval) applies per person.
 */
function EnrolDialog({ open, course, rounds, initialRound = '', onClose, onDone }) {
    // The course comes from the table's explicit choice; the round is picked here (or carried over from the round filter).
    const [round, setRound] = useState(() => (rounds.some((x) => String(x.id) === initialRound) ? initialRound : ''));
    const [search, setSearch] = useState('');
    const [q, setQ] = useState('');
    const [list, setList] = useState({ status: 'loading', items: [], total: 0 });
    const [picked, setPicked] = useState(() => new Map()); // userId → username
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState(null);

    useEffect(() => {
        const timer = setTimeout(() => setQ(search.trim().slice(0, 100)), 300);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        let cancelled = false;
        listEnrolmentCandidates(course.id, { q, pageSize: 25 }).then((res) => {
            if (cancelled) return;
            if (res.ok) setList({ status: 'ready', items: res.data?.items || [], total: Number(res.data?.total || 0) });
            else setList({ status: 'error', items: [], total: 0 });
        });
        return () => {
            cancelled = true;
        };
    }, [course.id, q]);

    const toggle = (item, on) =>
        setPicked((prev) => {
            const next = new Map(prev);
            if (on) next.set(item.userId, item.username);
            else next.delete(item.userId);
            return next;
        });

    const submit = async (event) => {
        event.preventDefault();
        if (busy) return;
        const errs = {};
        if (!round) errs.round = e.enrolNeedRound;
        if (!picked.size) errs.users = e.enrolNeedUsers;
        else if (picked.size > MAX_ENROL_AT_ONCE) errs.users = e.enrolTooMany(MAX_ENROL_AT_ONCE);
        setErrors(errs);
        if (Object.keys(errs).length) return;
        setBusy(true);
        const res = await batchEnrolRound({ courseId: Number(course.id), cohortId: Number(round), userKeys: [...picked.values()], dryRun: false });
        setBusy(false);
        if (!res.ok) {
            setErrors({ users: enrolFailure(res) });
            return;
        }
        const rows = res.data?.rows || [];
        setResults(rows.map((row) => ({ username: row.key, ok: row.result !== 'error', reason: row.result === 'error' ? batchRowFailure(row) : '' })));
        if (rows.some((row) => row.result !== 'error')) onDone();
    };
    const ok = results?.filter((x) => x.ok).length || 0;
    const bad = results?.filter((x) => !x.ok) || [];
    return (
        <Modal
            open={open}
            onClose={() => !busy && onClose()}
            dismissible={!busy}
            title={e.enrolDialog}
            icon={UserPlus}
            size="md"
            footer={
                results ? (
                    <Button onClick={onClose}>{e.close}</Button>
                ) : (
                    <>
                        <Button variant="secondary" onClick={onClose} disabled={busy}>
                            {e.cancel}
                        </Button>
                        <Button type="submit" form="enrol-form" loading={busy}>
                            {e.enrolSubmit(Math.min(picked.size, MAX_ENROL_AT_ONCE))}
                        </Button>
                    </>
                )
            }
        >
            {results ? (
                <div className="flex flex-col gap-3" aria-live="polite">
                    <p className="m-0 text-body font-medium text-ink">{e.enrolResult(ok, bad.length)}</p>
                    {bad.length ? (
                        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-body-sm">
                            {bad.map((x) => (
                                <li key={x.username} className="flex gap-2">
                                    <CircleX aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-danger" />
                                    <span className="min-w-0 [overflow-wrap:anywhere]">
                                        <span className="font-medium text-ink">{x.username}</span> · <span className="text-ink-2">{x.reason}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            ) : (
                <form id="enrol-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
                    <dl className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-panel bg-subtle px-4 py-3">
                        <dt className="text-body-sm text-ink-3">{e.enrolCourse}</dt>
                        <dd className="m-0 min-w-0 text-body font-medium text-ink [overflow-wrap:anywhere]">{course.title}</dd>
                    </dl>
                    <Field label={e.enrolRound} required error={errors.round}>
                        <Select options={rounds.map((x) => ({ value: String(x.id), label: roundLabel(x) }))} value={round} onChange={setRound} placeholder={e.enrolRoundPick} />
                    </Field>
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-body-sm font-medium text-ink">
                                {e.enrolPeople}
                                <span aria-hidden="true" className="ml-0.5 text-danger-ink">
                                    *
                                </span>
                            </span>
                            <span className="text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                                {e.enrolPicked(picked.size)}
                            </span>
                        </div>
                        <Input type="search" leadingIcon={Search} aria-label={e.enrolSearch} placeholder={e.enrolSearch} value={search} maxLength={100} onChange={(ev) => setSearch(ev.target.value)} />
                        {list.status === 'loading' ? (
                            <div aria-busy="true" className="flex flex-col gap-2">
                                {[0, 1, 2].map((i) => (
                                    <Skeleton key={i} height={40} className="w-full" rounded="rounded-control" />
                                ))}
                            </div>
                        ) : list.status === 'error' ? (
                            <p className="m-0 text-body-sm text-danger-ink">{e.enrolLoadError}</p>
                        ) : list.items.length === 0 ? (
                            <p className="m-0 py-4 text-center text-body text-ink-2">{e.enrolNone}</p>
                        ) : (
                            <ul className="m-0 flex max-h-[40vh] list-none flex-col overflow-y-auto rounded-panel border border-line p-0">
                                {list.items.map((item) => {
                                    const state = item.enrollment?.status || null;
                                    const blocked = Boolean(state) && !PICKABLE.has(state);
                                    return (
                                        <li key={item.userId} className="flex items-center gap-3 border-b border-line-subtle px-3 py-2 last:border-b-0">
                                            <Checkbox
                                                className="min-w-0 flex-1"
                                                disabled={blocked}
                                                checked={picked.has(item.userId)}
                                                onChange={(ev) => toggle(item, ev.target.checked)}
                                                label={
                                                    <span className="flex min-w-0 flex-col">
                                                        <span className="truncate text-body text-ink">{item.displayName}</span>
                                                        <span className="truncate text-caption text-ink-3">{item.username}</span>
                                                    </span>
                                                }
                                            />
                                            {blocked ? <StatusPill tone="neutral">{e.enrolState[state] || state}</StatusPill> : null}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {errors.users ? <p className="m-0 text-body-sm text-danger-ink">{errors.users}</p> : null}
                    </div>
                </form>
            )}
        </Modal>
    );
}

/**
 * ลงทะเบียน (Figma L-E1 – L-E4), admin only: the enrolments of one course
 * with round, status and request date; approve / reject requests, cancel
 * enrolments, and enrol people by username into a round.
 */
export default function EnrolmentAdmin({ user, initialCourse = '' }) {
    const toast = useToast();
    const params = useSearchParams();
    const [initial] = useState(() => parseEnrolQuery(params));
    // No default course: the operator picks the course before any action (product flow, feature map #2).
    const { courses, courseId, setCourseId, course, rounds } = useCoursePicker(initialCourse || initial.course, { autoSelect: false });
    const [category, setCategory] = useState('');
    const [filters, setFilters] = useState({ q: initial.q, round: initial.round, status: initial.status, onlyRequests: initial.onlyRequests });
    const [page, setPage] = useState(initial.page);
    // The name search is sent to the server after the operator pauses typing.
    const [searched, setSearched] = useState(initial.q);
    const [state, setState] = useState({ status: 'loading', raw: [], total: 0, error: null });
    const [dialog, setDialog] = useState(null);
    const [enrolOpen, setEnrolOpen] = useState(false);
    const [reason, setReason] = useState({ text: '', error: null });
    const seq = useRef(0);

    const roundName = useCallback((id) => roundLabel(rounds.data.find((x) => String(x.id) === id)) || e.noRound, [rounds.data]);

    useEffect(() => {
        const timer = setTimeout(() => setSearched(filters.q), 300);
        return () => clearTimeout(timer);
    }, [filters.q]);

    const apply = useCallback((id, res) => {
        if (id !== seq.current) return;
        if (!(res.ok && Array.isArray(res.data?.items))) {
            setState({ status: 'error', raw: [], total: 0, error: res.error?.message || null });
            return;
        }
        const total = Number(res.data.total || 0);
        // A reloaded link can ask for a page past the end: go to the last one.
        if (!res.data.items.length && total > 0 && res.data.page > 1) setPage(Math.ceil(total / PAGE_SIZE));
        else setState({ status: 'ready', raw: res.data.items, total, error: null });
    }, []);
    const { roundId: filterRound, status: filterStatus, q: filterQ } = enrolServerFilters({ ...filters, q: searched });
    const fetchAll = useCallback(() => {
        if (!courseId) return Promise.resolve();
        seq.current += 1;
        const id = seq.current;
        return listEnrollmentsPage({ courseId, roundId: filterRound, status: filterStatus, q: filterQ, page, pageSize: PAGE_SIZE }).then((res) => apply(id, res));
    }, [courseId, filterRound, filterStatus, filterQ, page, apply]);
    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);
    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    // Filters and paging live in the URL, so a reload or a shared link keeps the work table as it was.
    useEffect(() => {
        const next = `${window.location.pathname}${enrolQueryString({ course: courseId, ...filters, page })}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [courseId, filters, page]);

    const rowsAll = useMemo(() => (state.raw || []).map((item) => toEnrolRow(item, roundName)), [state.raw, roundName]);
    const rows = rowsAll;
    const byId = useMemo(() => new Map(rowsAll.map((row) => [row.id, row])), [rowsAll]);
    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);

    const courseOptions = courses.data.filter((c) => !category || String(c.categoryId) === category).map((c) => ({ value: String(c.id), label: c.title }));
    const categoryOptions = [{ value: '', label: e.filterAll }, ...courses.categories.map((c) => ({ value: String(c.id), label: c.name }))];
    const roundOptions = [{ value: '', label: e.filterAll }, ...rounds.data.map((x) => ({ value: String(x.id), label: roundLabel(x) }))];
    const statusOptions = [{ value: '', label: e.filterAll }, ...STATUSES.map((s) => ({ value: s, label: e.status[s] }))];
    const setFilter = (patch) => {
        // A status and the requests-only box would contradict each other: the last one chosen wins.
        const fixed = patch.status ? { ...patch, onlyRequests: false } : patch.onlyRequests ? { ...patch, status: '' } : patch;
        setFilters((prev) => ({ ...prev, ...fixed }));
        setPage(1);
    };
    const filtering = Boolean(filters.q || filters.round || filters.status || filters.onlyRequests);

    async function run(currentDialog) {
        const kind = currentDialog?.kind;
        const { eligible } = splitForAction(kind, currentDialog?.rows || []);
        let done = 0;
        let skips = [];
        let failed = 0;
        let why = '';
        const note = reason.text.trim();
        if (kind === 'reject' && !note) {
            setReason((prev) => ({ ...prev, error: e.reasonRequired }));
            return;
        }
        if (kind === 'cancel') {
            const out = await runSequential(eligible, (row) => cancelEnrollment(row.id));
            done = out.filter((x) => x.result.ok).length;
            const bad = out.filter((x) => !x.result.ok);
            failed = bad.length;
            why = bad[0] ? thaiError(bad[0].result) : '';
        } else if (eligible.length) {
            const res = await setEnrollmentStatus(
                eligible.map((row) => Number(row.id)),
                kind === 'approve' ? 'enrolled' : 'rejected',
                kind === 'reject' ? note : undefined,
            );
            if (res.ok) {
                done = Number(res.data?.updated ?? eligible.length);
                skips = Array.isArray(res.data?.skipped) ? res.data.skipped : [];
            } else {
                failed = eligible.length;
                why = thaiError(res);
            }
        }
        if (done) toast.success(kind === 'approve' ? e.approved(done) : kind === 'reject' ? e.rejected(done) : e.cancelled(done));
        if (skips.length) {
            const names = new Map((currentDialog?.rows || []).map((row) => [row.id, row.name]));
            toast.info(e.serverSkipped(skips.length, skippedSummary(skips, (id) => names.get(id))), { duration: 10000 });
        }
        if (failed) toast.error(e.partFailed(failed, why));
        currentDialog?.clear?.();
        setDialog(null);
        fetchAll();
    }

    const openDialog = (next) => {
        setReason({ text: '', error: null });
        setDialog(next);
    };

    const bulkActions = [
        { key: 'approve', label: e.actApprove, icon: Check, disabled: (ids) => !splitForAction('approve', pick(ids)).eligible.length, onClick: (ids, { clear }) => openDialog({ kind: 'approve', rows: pick(ids), clear }) },
        { key: 'reject', label: e.actReject, icon: CircleX, disabled: (ids) => !splitForAction('reject', pick(ids)).eligible.length, onClick: (ids, { clear }) => openDialog({ kind: 'reject', rows: pick(ids), clear }) },
        { key: 'cancel', label: e.actCancel, icon: X, tone: 'danger', disabled: (ids) => !splitForAction('cancel', pick(ids)).eligible.length, onClick: (ids, { clear }) => openDialog({ kind: 'cancel', rows: pick(ids), clear }) },
    ];

    const columns = [
        { key: 'name', header: e.colLearner, role: 'primary', width: '34%', cell: (row) => <span className="text-body font-medium text-ink [overflow-wrap:anywhere]">{row.name}</span> },
        {
            key: 'round',
            header: e.colRound,
            width: '26%',
            cell: (row) => {
                const r = rounds.data.find((x) => String(x.id) === row.roundId);
                const from = shortThaiDate(r?.start_at);
                const to = shortThaiDate(r?.end_at);
                return (
                    <span className="flex min-w-0 flex-col">
                        <span className="text-body text-ink [overflow-wrap:anywhere]">{row.roundName || e.noRound}</span>
                        {r ? <span className="text-caption text-ink-3 tabular-nums">{from || to ? `${from || '—'} – ${to || '—'}` : e.noRoundDates}</span> : null}
                    </span>
                );
            },
        },
        {
            key: 'status',
            header: e.colStatus,
            role: 'status',
            width: '20%',
            cell: (row) => (
                <span className="flex flex-col items-start gap-1">
                    <LegacyStatusPill status={row.status} />
                    {row.reason ? <span className="text-caption text-ink-2 [overflow-wrap:anywhere]">{e.reasonShown(row.reason)}</span> : null}
                </span>
            ),
        },
        { key: 'requested', header: e.colRequested, width: '20%', cell: (row) => <span className="text-body text-ink tabular-nums">{shortThaiDate(row.enrolledAt) || '—'}</span> },
    ];

    const kind = dialog?.kind;
    const { eligible, skipped: skippedRows } = kind ? splitForAction(kind, dialog.rows || []) : { eligible: [], skipped: [] };
    const skipped = skippedRows.length;

    return (
        <AdminShell
            user={user}
            title={e.enrolTitle}
            actions={
                <Button leadingIcon={UserPlus} onClick={() => setEnrolOpen(true)} disabled={!course || rounds.status !== 'ready' || rounds.data.length === 0}>
                    {e.enrolDialog}
                </Button>
            }
        >
            <DataTable
                toolbar={
                    <div className="flex flex-col gap-3 w-full min-w-0">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <Select aria-label={e.filterCategory} prefix={e.filterCategory} options={categoryOptions} value={category} onChange={(v) => setCategory(v)} />
                            <Select
                                aria-label={e.filterCourse}
                                prefix={e.filterCourse}
                                options={courseOptions}
                                value={courseId}
                                onChange={(v) => {
                                    setCourseId(v);
                                    setFilter({ round: '' });
                                }}
                                placeholder={courses.status === 'error' ? e.coursesError : e.pickCourse}
                            />
                            <Select aria-label={e.filterRound} prefix={e.filterRound} options={roundOptions} value={filters.round} onChange={(v) => setFilter({ round: v })} />
                        </div>
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                            <div className="w-full lg:max-w-[354px]">
                                <Input
                                    type="search"
                                    leadingIcon={Search}
                                    aria-label={e.nameSearchLabel}
                                    placeholder={e.nameSearch}
                                    value={filters.q}
                                    maxLength={100}
                                    onChange={(ev) => setFilter({ q: ev.target.value })}
                                />
                            </div>
                            <div className="lg:w-auto lg:min-w-[136px]">
                                <Select aria-label={e.filterStatus} prefix={e.filterStatus} options={statusOptions} value={filters.status} onChange={(v) => setFilter({ status: v })} />
                            </div>
                            <Checkbox label={e.onlyRequests} checked={filters.onlyRequests} onChange={(ev) => setFilter({ onlyRequests: ev.target.checked })} />
                            <Button variant="ghost" onClick={() => setFilter({ q: '', round: '', status: '', onlyRequests: false })} disabled={!filtering}>
                                {e.clearFilters}
                            </Button>
                        </div>
                    </div>
                }
                label={e.enrolTable}
                columns={columns}
                rows={courseId ? rows : []}
                rowLabel={(row) => row.name}
                status={!courseId && courses.status === 'ready' ? 'ready' : state.status}
                errorTitle={e.enrolError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={courseId ? e.enrolEmpty : courses.data.length ? e.pickCourseFirst : e.noCourses}
                noResultsTitle={e.enrolNoResults(filters.q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={() => setFilter({ q: '', round: '', status: '', onlyRequests: false })}>
                        {e.clearFilters}
                    </Button>
                }
                selectable
                bulkActions={bulkActions}
                resetKey={`${courseId}|${JSON.stringify(filters)}|${page}`}
                footer={state.status === 'ready' && state.total > 0 ? <Pagination page={page} pageSize={PAGE_SIZE} total={state.total} unit={e.unit} onPageChange={setPage} /> : null}
            />

            <ConfirmDialog
                open={Boolean(kind)}
                tone={kind === 'approve' ? 'default' : 'danger'}
                icon={kind === 'approve' ? Check : kind === 'reject' ? CircleX : undefined}
                title={kind === 'approve' ? e.approveTitle(eligible.length) : kind === 'reject' ? e.rejectTitle(eligible.length) : e.cancelTitle(eligible.length)}
                details={[
                    { label: e.detailCourse, value: course?.title || '' },
                    { label: e.detailLearners, value: eligible.length === 1 ? eligible[0].name : e.people(eligible.length) },
                    { label: e.detailSetTo, value: kind === 'approve' ? e.setApproved : kind === 'reject' ? e.setRejected : e.setCancelled },
                    ...(skipped ? [{ label: e.detailSkipped, value: e.skipped(skipped) }] : []),
                ]}
                warning={kind === 'cancel' ? e.cancelWarn : kind === 'reject' ? e.rejectWarn : undefined}
                confirmLabel={kind === 'approve' ? e.approveLabel(eligible.length) : kind === 'reject' ? e.rejectLabel(eligible.length) : e.cancelLabel(eligible.length)}
                onCancel={() => setDialog(null)}
                onConfirm={() => run(dialog)}
            >
                {skipped ? (
                    <div className="flex flex-col gap-1.5">
                        <span className="text-body-sm font-medium text-ink">{e.skipList}</span>
                        <ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto rounded-panel border border-line-subtle bg-subtle p-3 text-body-sm">
                            {skippedRows.slice(0, 5).map((row) => (
                                <li key={row.id} className="min-w-0 [overflow-wrap:anywhere]">
                                    <span className="font-medium text-ink">{row.name}</span> <span className="text-ink-2">· {row.why}</span>
                                </li>
                            ))}
                            {skipped > 5 ? <li className="text-ink-3">{e.skipMore(skipped - 5)}</li> : null}
                        </ul>
                    </div>
                ) : null}
                {kind === 'reject' ? (
                    <Field label={e.reasonLabel} required error={reason.error}>
                        {/* The check is ours (Thai message), not the browser's. */}
                        <Textarea required={false} rows={3} maxLength={REASON_MAX} value={reason.text} onChange={(ev) => setReason({ text: ev.target.value, error: null })} />
                    </Field>
                ) : null}
            </ConfirmDialog>

            {enrolOpen && course ? <EnrolDialog open course={course} rounds={rounds.data} initialRound={filters.round} onClose={() => setEnrolOpen(false)} onDone={fetchAll} /> : null}
        </AdminShell>
    );
}
