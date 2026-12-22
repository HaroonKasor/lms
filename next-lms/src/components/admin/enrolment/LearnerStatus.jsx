'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Search, ShieldCheck } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Field, Input, Pagination, ProgressBar, Select, Textarea, useToast } from '@/components/ui';
import { listAllLearners, listCourseEnrollments, setEnrollmentStatus } from '@/components/admin/rounds/api';
import { ACTION_APPLIES, mergeLearnerStatus, relativeThai } from '@/components/admin/rounds/model';
import { LearnerStatusPill } from '@/components/admin/rounds/RoundLearners';
import { r } from '@/components/admin/rounds/strings';
import { e } from './strings';
import { useCoursePicker } from './useCoursePicker';

const PAGE_SIZE = 25;
const STATUS_ORDER = ['pending', 'not_started', 'learning', 'completed', 'failed', 'suspended', 'rejected', 'cancelled'];
const thaiError = (res) => (res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : e.failed);
const learnerName = (row) => row.user?.name || row.user?.username || `#${row.userId}`;

/**
 * สถานะผู้เรียน (Figma L-G1 – L-G3), admins and instructors. Learners of the
 * chosen course's rounds (the round learners API, which enforces "own
 * courses" for instructors); suspend / restore uses the admin-only status API,
 * so instructors see those actions disabled.
 */
export default function LearnerStatus({ user, initialCourse = '' }) {
    const toast = useToast();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const { courses, courseId, setCourseId, course, rounds } = useCoursePicker(initialCourse, { autoSelect: false }); // explicit course, as in the product flow
    const [filters, setFilters] = useState({ q: '', round: '', status: '' });
    const [page, setPage] = useState(1);
    const [state, setState] = useState({ status: 'loading', rows: [], error: null });
    const [dialog, setDialog] = useState(null);
    const seq = useRef(0);

    const apply = useCallback((id, results, legacy, roundList) => {
        if (id !== seq.current) return;
        const bad = results.find((res) => !res.ok);
        if (bad) {
            setState({ status: 'error', rows: [], error: bad.error?.message || null });
            return;
        }
        const legacyById = legacy?.ok && Array.isArray(legacy.data) ? new Map(legacy.data.map((x) => [String(x.id), x.status])) : null;
        const rows = results.flatMap((res, i) => mergeLearnerStatus(res.data.learners, legacyById).map((row) => ({ ...row, round: roundList[i] })));
        setState({ status: 'ready', rows, error: null });
    }, []);

    const fetchAll = useCallback(() => {
        if (rounds.status !== 'ready') return Promise.resolve();
        seq.current += 1;
        const id = seq.current;
        const roundList = filters.round ? rounds.data.filter((x) => String(x.id) === filters.round) : rounds.data;
        return Promise.all([Promise.all(roundList.map((x) => listAllLearners(courseId, x.id))), isAdmin ? listCourseEnrollments(courseId) : Promise.resolve(null)]).then(([results, legacy]) =>
            apply(id, results, legacy, roundList),
        );
    }, [rounds, filters.round, courseId, isAdmin, apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);
    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const filtered = useMemo(() => {
        const needle = filters.q.trim().toLowerCase();
        return state.rows.filter((row) => {
            if (filters.status && row.status !== filters.status) return false;
            if (needle && !`${row.user?.name || ''} ${row.user?.username || ''}`.toLowerCase().includes(needle)) return false;
            return true;
        });
    }, [state.rows, filters.q, filters.status]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(page, pageCount);
    const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const byId = useMemo(() => new Map(state.rows.map((row) => [String(row.enrollmentId), row])), [state.rows]);
    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);
    const [reasonText, setReasonText] = useState('');
    const openSuspend = (next) => {
        setReasonText('');
        setDialog(next);
    };
    const setFilter = (patch) => {
        setFilters((prev) => ({ ...prev, ...patch }));
        setPage(1);
    };

    async function run(currentDialog) {
        const kind = currentDialog?.kind;
        const eligible = (currentDialog?.rows || []).filter(ACTION_APPLIES[kind]);
        if (eligible.length) {
            const note = kind === 'suspend' ? reasonText.trim() || undefined : undefined;
            const res = await setEnrollmentStatus(
                eligible.map((row) => Number(row.enrollmentId)),
                kind === 'suspend' ? 'suspended' : 'enrolled',
                note,
            );
            if (res.ok) toast.success(kind === 'suspend' ? e.suspended(Number(res.data?.updated ?? eligible.length)) : e.restored(Number(res.data?.updated ?? eligible.length)));
            else toast.error(thaiError(res));
        }
        currentDialog?.clear?.();
        setDialog(null);
        fetchAll();
    }

    const columns = [
        {
            key: 'learner',
            header: e.colLearner,
            role: 'primary',
            width: '24%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-medium text-ink">{learnerName(row)}</span>
                    {row.user?.username && row.user?.name ? <span className="truncate text-caption text-ink-3">{row.user.username}</span> : null}
                </div>
            ),
        },
        {
            key: 'course',
            header: e.colCourseRound,
            width: '28%',
            cell: (row) => <span className="text-body text-ink [overflow-wrap:anywhere]">{`${course?.title || ''} · ${row.round?.name || row.round?.code || ''}`}</span>,
        },
        { key: 'status', header: e.colStatus, role: 'status', width: '14%', cell: (row) => <LearnerStatusPill status={row.status} /> },
        {
            key: 'progress',
            header: e.colProgress,
            width: '18%',
            cell: (row) => (
                <div className="flex items-center gap-3">
                    <ProgressBar value={row.progress} label={`${e.colProgress} ${learnerName(row)}`} className="max-w-[96px]" tone={row.status === 'completed' ? 'success' : 'brand'} />
                    <span className="w-11 shrink-0 text-right text-body text-ink-2 tabular-nums">{`${Math.round(row.progress)}%`}</span>
                </div>
            ),
        },
        { key: 'activity', header: e.colActivity, width: '16%', cell: (row) => <span className="text-body text-ink-2">{row.lastActivityAt ? relativeThai(row.lastActivityAt) : '—'}</span> },
    ];

    const reason = isAdmin ? undefined : e.adminOnly;
    const rowMenu = (row) => [
        {
            label: e.actSuspend,
            icon: Ban,
            disabled: !isAdmin || !ACTION_APPLIES.suspend(row),
            reason: reason || (!ACTION_APPLIES.suspend(row) ? r.learnerStatus[row.status] : undefined),
            onSelect: () => openSuspend({ kind: 'suspend', rows: [row] }),
        },
        {
            label: e.actRestore,
            icon: ShieldCheck,
            disabled: !isAdmin || !ACTION_APPLIES.restore(row),
            reason: reason || (!ACTION_APPLIES.restore(row) ? e.restoreNeedsSuspended : undefined),
            onSelect: () => setDialog({ kind: 'restore', rows: [row] }),
        },
    ];
    const bulkActions = [
        { key: 'suspend', label: e.actSuspend, icon: Ban, disabled: (ids) => !isAdmin || !pick(ids).some(ACTION_APPLIES.suspend), onClick: (ids, { clear }) => openSuspend({ kind: 'suspend', rows: pick(ids), clear }) },
        {
            key: 'restore',
            label: e.actRestore,
            icon: ShieldCheck,
            disabled: (ids) => !isAdmin || !pick(ids).some(ACTION_APPLIES.restore),
            onClick: (ids, { clear }) => setDialog({ kind: 'restore', rows: pick(ids), clear }),
        },
    ];

    const kind = dialog?.kind;
    const eligible = kind ? (dialog.rows || []).filter(ACTION_APPLIES[kind]) : [];
    const skipped = kind ? (dialog.rows || []).length - eligible.length : 0;
    const filtering = Boolean(filters.q || filters.status);
    const tableStatus = courses.status === 'error' ? 'error' : !courseId && courses.status === 'ready' ? 'ready' : rounds.status === 'error' ? 'error' : state.status;

    return (
        <AdminShell user={user} title={e.statusTitle}>
            <DataTable
                toolbar={
                    <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center w-full min-w-0">
                        <div className="w-full lg:w-[320px]">
                            <Input type="search" leadingIcon={Search} aria-label={e.statusSearch} placeholder={e.statusSearch} value={filters.q} maxLength={100} onChange={(ev) => setFilter({ q: ev.target.value })} />
                        </div>
                        <div className="lg:w-auto lg:min-w-[200px] lg:max-w-[280px]">
                            <Select
                                aria-label={e.filterCourse}
                                prefix={e.filterCourse}
                                options={courses.data.map((c) => ({ value: String(c.id), label: c.title }))}
                                value={courseId}
                                onChange={(v) => {
                                    setCourseId(v);
                                    setFilter({ round: '' });
                                }}
                                placeholder={e.pickCourse}
                            />
                        </div>
                        <div className="lg:w-auto lg:min-w-[128px]">
                            <Select
                                aria-label={e.filterRoundShort}
                                prefix={e.filterRoundShort}
                                options={[{ value: '', label: e.filterAll }, ...rounds.data.map((x) => ({ value: String(x.id), label: x.code }))]}
                                value={filters.round}
                                onChange={(v) => setFilter({ round: v })}
                            />
                        </div>
                        <div className="lg:w-auto lg:min-w-[136px]">
                            <Select
                                aria-label={e.filterStatus}
                                prefix={e.filterStatus}
                                options={[{ value: '', label: e.filterAll }, ...STATUS_ORDER.map((s) => ({ value: s, label: r.learnerStatus[s] }))]}
                                value={filters.status}
                                onChange={(v) => setFilter({ status: v })}
                            />
                        </div>
                    </div>
                }
                label={e.statusTable}
                columns={columns}
                rows={courseId ? rows : []}
                getRowId={(row) => String(row.enrollmentId)}
                rowLabel={learnerName}
                status={tableStatus}
                errorTitle={courses.status === 'error' ? e.coursesError : e.statusError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={courseId ? e.statusEmpty : courses.data.length ? e.pickCourseFirst : e.noCourses}
                noResultsTitle={e.enrolNoResults(filters.q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={() => setFilter({ q: '', status: '' })}>
                        {e.clearFilters}
                    </Button>
                }
                selectable
                bulkActions={bulkActions}
                resetKey={`${courseId}|${JSON.stringify(filters)}|${current}`}
                rowMenu={rowMenu}
                footer={tableStatus === 'ready' && filtered.length > 0 ? <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} unit={e.unit} onPageChange={setPage} /> : null}
            />
            <ConfirmDialog
                open={Boolean(kind)}
                tone={kind === 'suspend' ? 'danger' : 'default'}
                icon={kind === 'suspend' ? Ban : ShieldCheck}
                title={kind === 'suspend' ? e.suspendTitle(eligible.length) : e.restoreTitle(eligible.length)}
                details={[
                    { label: e.detailCourse, value: course?.title || '' },
                    { label: e.detailLearners, value: eligible.length === 1 ? learnerName(eligible[0]) : e.people(eligible.length) },
                    ...(skipped ? [{ label: e.detailSkipped, value: e.skipped(skipped) }] : []),
                ]}
                warning={kind === 'suspend' ? e.suspendWarn : undefined}
                confirmLabel={kind === 'suspend' ? e.suspendLabel(eligible.length) : e.restoreLabel(eligible.length)}
                onCancel={() => setDialog(null)}
                onConfirm={() => run(dialog)}
            >
                {kind === 'suspend' ? (
                    <Field label={e.reasonLabel}>
                        <Textarea rows={3} maxLength={500} value={reasonText} onChange={(ev) => setReasonText(ev.target.value)} />
                    </Field>
                ) : null}
            </ConfirmDialog>
        </AdminShell>
    );
}
