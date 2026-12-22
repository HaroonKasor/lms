'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleAlert, EyeOff, Flag, Globe, Pencil, Plus, Power, PowerOff, Trash2, Users } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ConfirmDialog, DataTable, Modal, Pagination, StatusPill, buttonClasses, useToast } from '@/components/ui';
import CourseHeader from './CourseHeader';
import { ROUND_ROUTES, deleteRound, listRounds, updateRound } from './api';
import { rangeText, registrationText, roundStatus, roundVisibility } from './model';
import { r } from './strings';

const PAGE_SIZE = 10;

export function RoundStatusPill({ status }) {
    return <StatusPill tone={status === 'active' ? 'success' : 'neutral'}>{r.status[status]}</StatusPill>;
}
export function VisibilityPill({ value }) {
    return (
        <StatusPill tone={value === 'public' ? 'info' : 'neutral'} icon={value === 'public' ? Globe : EyeOff}>
            {r.visibility[value]}
        </StatusPill>
    );
}

export default function RoundListView({ user, course }) {
    const router = useRouter();
    const toast = useToast();
    const courseId = String(course.id);
    const [state, setState] = useState({ status: 'loading', rounds: [], counts: new Map(), error: null });
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'blocked', round, count }
    const [busyId, setBusyId] = useState(null);
    const seq = useRef(0);

    const apply = useCallback((id, rounds, counts) => {
        if (id !== seq.current) return;
        if (!rounds.ok) {
            setState({ status: 'error', rounds: [], counts: new Map(), error: rounds.error?.message || null });
            return;
        }
        setState({ status: 'ready', rounds: rounds.data?.rounds || [], counts, error: null });
    }, []);

    const fetchAll = useCallback(async () => {
        seq.current += 1;
        const id = seq.current;
        const rounds = await listRounds(courseId);
        const counts = new Map();
        // seatsTaken counts active enrolments only (cancelled ones free their seat and never block a delete).
        for (const round of rounds.ok ? rounds.data?.rounds || [] : []) {
            if (round.seatsTaken !== undefined && round.seatsTaken !== null) counts.set(String(round.id), Number(round.seatsTaken) || 0);
        }
        apply(id, rounds, counts);
    }, [courseId, apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const now = new Date();
    const pageCount = Math.max(1, Math.ceil(state.rounds.length / PAGE_SIZE));
    const current = Math.min(page, pageCount);
    const rows = state.rounds.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const countOf = (round) => state.counts.get(String(round.id));

    async function toggle(round) {
        if (busyId) return;
        const next = roundStatus(round, course) === 'active' ? 'inactive' : 'active';
        setBusyId(round.id);
        const res = await updateRound(courseId, round.id, { status: next });
        setBusyId(null);
        if (!res.ok) {
            toast.error(res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error.message : r.failed);
            return;
        }
        toast.success(next === 'active' ? r.opened : r.closed);
        load();
    }

    const askDelete = (round) => {
        const count = countOf(round);
        setDialog({ kind: count ? 'blocked' : 'delete', round, count: count ?? null });
    };

    async function confirmDelete(current) {
        const round = current?.round;
        if (!round) return;
        const res = await deleteRound(courseId, round.id);
        if (!res.ok) {
            if (res.error?.code === 'ROUND_HAS_ENROLMENTS') {
                setDialog({ kind: 'blocked', round, count: current.count });
                return;
            }
            setDialog(null);
            toast.error(res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error.message : r.failed);
            return;
        }
        setDialog(null);
        toast.success(r.deleted);
        load();
    }

    const columns = [
        {
            key: 'round',
            header: r.colRound,
            role: 'primary',
            width: '20%',
            cell: (round) => (
                <div className="flex min-w-0 flex-col">
                    <Link href={ROUND_ROUTES.learners(courseId, round.id)} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                        {round.code}
                    </Link>
                    <span className="truncate text-caption text-ink-3">{round.name}</span>
                </div>
            ),
        },
        {
            key: 'registration',
            header: r.colRegistration,
            width: '18%',
            cell: (round) => {
                const reg = registrationText(round, now);
                if (reg.kind === 'closed') {
                    return (
                        <StatusPill tone="warning" icon={Flag}>
                            {reg.text}
                        </StatusPill>
                    );
                }
                return <span className="text-body text-ink">{reg.text}</span>;
            },
        },
        { key: 'learning', header: r.colLearning, width: '18%', cell: (round) => <span className="text-body text-ink">{rangeText(round.start_at, round.end_at) || r.learnAnytime}</span> },
        {
            key: 'learners',
            header: r.colLearners,
            width: '11%',
            cell: (round) => {
                const count = countOf(round);
                const max = round.max_learners;
                return (
                    <div className="flex flex-col items-start gap-1">
                        <span className="text-body text-ink tabular-nums">{count === undefined ? '—' : r.seats(count, max)}</span>
                        {max && count !== undefined && count >= max ? (
                            <StatusPill tone="warning" icon={Users}>
                                {r.full}
                            </StatusPill>
                        ) : null}
                    </div>
                );
            },
        },
        { key: 'status', header: r.colStatus, role: 'status', width: '12%', cell: (round) => <RoundStatusPill status={roundStatus(round, course)} /> },
        { key: 'visibility', header: r.colVisibility, width: '11%', cell: (round) => <VisibilityPill value={roundVisibility(round, course)} /> },
        {
            key: 'open',
            header: <span className="sr-only">{r.learnersButton}</span>,
            width: '10%',
            cell: (round) => (
                <Link href={ROUND_ROUTES.learners(courseId, round.id)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                    <Users aria-hidden="true" size={16} />
                    {r.learnersButton}
                </Link>
            ),
        },
    ];

    const rowMenu = (round) => {
        const active = roundStatus(round, course) === 'active';
        return [
            { label: r.menuEdit, icon: Pencil, onSelect: () => router.push(ROUND_ROUTES.edit(courseId, round.id)) },
            { label: r.menuLearners, icon: Users, onSelect: () => router.push(ROUND_ROUTES.learners(courseId, round.id)) },
            { label: active ? r.menuClose : r.menuOpen, icon: active ? PowerOff : Power, disabled: Boolean(busyId), onSelect: () => toggle(round) },
            { type: 'separator' },
            { label: r.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => askDelete(round) },
        ];
    };

    const one = dialog?.round;
    return (
        <AdminShell
            user={user}
            activeHref={ROUND_ROUTES.courses}
            title={r.pageTitle}
            breadcrumb={<Breadcrumb items={[{ label: r.breadcrumbCourses, href: ROUND_ROUTES.courses }]} />}
            actions={
                <Link href={ROUND_ROUTES.create(courseId)} className={buttonClasses({ variant: 'primary' })}>
                    <Plus aria-hidden="true" size={18} />
                    {r.add}
                </Link>
            }
        >
            <CourseHeader code={course.courseCode} title={course.title} type={course.authoringType} course={course} />
            <DataTable
                label={r.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(round) => `${round.code} ${round.name}`}
                status={state.status}
                errorTitle={r.loadError}
                errorMessage={state.error}
                onRetry={load}
                emptyTitle={r.emptyTitle}
                emptyAction={
                    <Link href={ROUND_ROUTES.create(courseId)} className={buttonClasses({ size: 'sm' })}>
                        <Plus aria-hidden="true" size={16} />
                        {r.add}
                    </Link>
                }
                rowMenu={rowMenu}
                skeletonRows={3}
                footer={state.status === 'ready' && state.rounds.length > 0 ? <Pagination page={current} pageSize={PAGE_SIZE} total={state.rounds.length} unit={r.unit} onPageChange={setPage} /> : null}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                title={r.deleteTitle}
                details={one ? [{ label: r.deleteRound, value: `${one.code} · ${one.name}` }] : []}
                warning={r.deleteWarning}
                confirmLabel={r.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => confirmDelete(dialog)}
            />

            <Modal
                open={dialog?.kind === 'blocked'}
                onClose={() => setDialog(null)}
                title={r.blockedTitle}
                tone="danger"
                size="sm"
                icon={CircleAlert}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setDialog(null)}>
                            {r.close}
                        </Button>
                        {one ? <Button onClick={() => router.push(ROUND_ROUTES.learners(courseId, one.id))}>{r.viewLearners}</Button> : null}
                    </>
                }
            >
                {one ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{r.deleteRound}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{`${one.code} · ${one.name}`}</dd>
                            {dialog?.count ? (
                                <>
                                    <dt className="text-ink-3">{r.blockedLearners}</dt>
                                    <dd className="m-0 font-medium text-ink tabular-nums">{r.learnersCount(dialog.count)}</dd>
                                </>
                            ) : null}
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                            <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                            <p className="m-0 min-w-0">{r.blockedNote}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>
        </AdminShell>
    );
}
