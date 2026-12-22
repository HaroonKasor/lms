'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CircleX, Hourglass, Search, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Pagination, Select, StatusPill, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { courseOptions, filterRows, toRow } from './model';
import { k } from './strings';

const PAGE_SIZE = 25;
const MAX_PAGES = 5;

const listPage = (page) => apiFetch(`/api/admin/courses/certificates?page=${page}&pageSize=100`);
const decide = (ids, decision) => apiFetch('/api/admin/courses/certificates', { method: 'PATCH', body: { requestIds: ids.map(Number), decision } });
const thaiError = (res) => (res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : k.failed);

async function listAll() {
    const first = await listPage(1);
    if (!first.ok) return first;
    const total = Number(first.data?.total || 0);
    const requests = [...(first.data?.requests || [])];
    for (let page = 2; page <= Math.min(MAX_PAGES, Math.ceil(total / 100)); page += 1) {
        const next = await listPage(page);
        if (!next.ok) return next;
        requests.push(...(next.data?.requests || []));
    }
    return { ok: true, data: { total, requests } };
}

/**
 * Certificate approval queue (Figma L-D4.1 – L-D4.5), admin only. Approve or
 * reject one request from its row, or many from the bulk bar (≤ 200 per call,
 * one transaction). Both are final: the API makes a decision immutable.
 */
export default function CertificateRequests({ user }) {
    const toast = useToast();
    const [state, setState] = useState({ status: 'loading', rows: [], error: null });
    const [q, setQ] = useState('');
    const [course, setCourse] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { decision, rows, clear }
    const seq = useRef(0);

    const apply = useCallback((id, res) => {
        if (id !== seq.current) return;
        if (res.ok) setState({ status: 'ready', rows: (res.data.requests || []).map(toRow), error: null });
        else setState({ status: 'error', rows: [], error: res.error?.message || null });
    }, []);
    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return listAll().then((res) => apply(id, res));
    }, [apply]);
    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);
    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const filtered = useMemo(() => filterRows(state.rows, { q, course }), [state.rows, q, course]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(page, pageCount);
    const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const byId = useMemo(() => new Map(state.rows.map((row) => [row.id, row])), [state.rows]);
    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);

    async function run(current) {
        const list = current?.rows || [];
        if (!list.length) return;
        const res = await decide(
            list.map((row) => row.id),
            current.decision,
        );
        if (!res.ok) {
            toast.error(thaiError(res));
            setDialog(null);
            return;
        }
        toast.success(current.decision === 'approved' ? k.approved(list.length) : k.rejected(list.length));
        current.clear?.();
        setDialog(null);
        fetchAll();
    }

    const columns = [
        {
            key: 'learner',
            header: k.colLearner,
            role: 'primary',
            width: '24%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-medium text-ink">{row.name}</span>
                    {row.username && row.username !== row.name ? <span className="truncate text-caption text-ink-3">{row.username}</span> : null}
                </div>
            ),
        },
        { key: 'course', header: k.colCourse, width: '30%', cell: (row) => <span className="text-body text-ink [overflow-wrap:anywhere]">{row.courseTitle}</span> },
        { key: 'completed', header: k.colCompleted, width: '13%', cell: (row) => <span className="text-body text-ink tabular-nums">{row.completedText}</span> },
        {
            key: 'status',
            header: k.colStatus,
            role: 'status',
            width: '12%',
            cell: () => (
                <StatusPill tone="warning" icon={Hourglass}>
                    {k.pending}
                </StatusPill>
            ),
        },
        {
            key: 'actions',
            header: <span className="sr-only">{k.rowActions('')}</span>,
            width: '21%',
            cell: (row) => (
                <div className="flex flex-wrap justify-end gap-2" role="group" aria-label={k.rowActions(row.name)}>
                    <Button size="sm" leadingIcon={Check} onClick={() => setDialog({ decision: 'approved', rows: [row] })}>
                        {k.approve}
                    </Button>
                    <Button size="sm" variant="secondary" leadingIcon={X} onClick={() => setDialog({ decision: 'rejected', rows: [row] })}>
                        {k.reject}
                    </Button>
                </div>
            ),
        },
    ];

    const bulkActions = [
        { key: 'reject', label: k.reject, icon: X, onClick: (ids, { clear }) => setDialog({ decision: 'rejected', rows: pick(ids), clear }) },
        { key: 'approve', label: k.approve, icon: Check, onClick: (ids, { clear }) => setDialog({ decision: 'approved', rows: pick(ids), clear }) },
    ];

    const list = dialog?.rows || [];
    const approve = dialog?.decision === 'approved';
    const single = list.length === 1 ? list[0] : null;

    return (
        <AdminShell user={user} title={k.pageTitle}>
            <DataTable
                toolbar={
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center w-full min-w-0">
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={k.searchLabel}
                                placeholder={k.searchPlaceholder}
                                value={q}
                                maxLength={100}
                                onChange={(e) => {
                                    setQ(e.target.value);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="lg:w-auto lg:min-w-[128px]">
                            <Select
                                aria-label={k.course}
                                prefix={k.filterCourse}
                                options={[{ value: '', label: k.filterAll }, ...courseOptions(state.rows)]}
                                value={course}
                                onChange={(v) => {
                                    setCourse(v);
                                    setPage(1);
                                }}
                            />
                        </div>
                    </div>
                }
                label={k.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.name}
                status={state.status}
                errorTitle={k.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={Boolean(q || course)}
                emptyTitle={k.emptyTitle}
                noResultsTitle={k.noResults(q)}
                noResultsAction={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            setQ('');
                            setCourse('');
                        }}
                    >
                        {k.clearFilters}
                    </Button>
                }
                selectable
                bulkActions={bulkActions}
                resetKey={`${q}|${course}|${current}|${state.rows.length}`}
                footer={state.status === 'ready' && filtered.length > 0 ? <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} unit={k.unit} onPageChange={setPage} /> : null}
            />
            <ConfirmDialog
                open={Boolean(dialog)}
                tone={approve ? 'default' : 'danger'}
                icon={approve ? Check : CircleX}
                title={approve ? k.approveTitle(list.length) : k.rejectTitle(list.length)}
                details={[{ label: k.learner, value: list[0] ? k.andMore(list[0].name, list.length - 1) : '' }, ...(single ? [{ label: k.course, value: single.courseTitle }] : [])]}
                warning={approve ? k.approveWarning : k.rejectWarning}
                confirmLabel={approve ? k.approveN(list.length) : k.rejectN(list.length)}
                onCancel={() => setDialog(null)}
                onConfirm={() => run(dialog)}
            />
        </AdminShell>
    );
}
