'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleAlert, CircleOff, Eye, Filter, KeyRound, Lock, Pencil, Plus, Search, ShieldCheck, Trash2, TriangleAlert, Users } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Button, ConfirmDialog, DataTable, Input, Modal, Pagination, Select, Skeleton, StatusPill, buttonClasses, formatThaiDate, useToast } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { listAllTrash, listUsers } from '@/components/admin/users/api';
import { lastLoginText, liveUsers, pageOf } from '@/components/admin/users/rows';
import { PREVIEW_ENABLED, ROUTES, deleteGroup, getGroupPermissions, listGroups, runLimited, startPreview } from './api';
import { filterGroupRows, withCounts } from './rows';
import { g } from './strings';
import { countGrants } from './permissions/matrix';
import { p } from './permissions/strings';

const PAGE_SIZE = 20;
const PERM_CONCURRENCY = 4;

/**
 * Groups list (Figma R1.1 606:67101, states R1.2–R1.5, row menu R5.1,
 * delete blocked R5.2, phone M1). The "สิทธิ์" column reads each group's
 * grants (main admin only: anyone else gets 403 and the column is left out).
 * Member counts come from the same live-user list the members tab shows.
 */
export default function GroupListView({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', groups: [], users: [], error: null });
    const [grants, setGrants] = useState({ status: 'loading', byId: {} });
    const [q, setQ] = useState('');
    const [perm, setPerm] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'blocked', group }
    const [now, setNow] = useState(null);
    const seq = useRef(0);

    const fetchGrants = useCallback(
        async (groups, mine) => {
            setGrants({ status: 'loading', byId: {} });
            const results = await runLimited(groups, PERM_CONCURRENCY, (group) => getGroupPermissions(group.id));
            if (mine !== seq.current) return;
            if (results.some((result) => check(result))) return;
            if (results.length && results.every((result) => result.status === 403)) {
                setGrants({ status: 'forbidden', byId: {} });
                return;
            }
            const byId = {};
            results.forEach((result, index) => {
                const id = String(groups[index].id);
                byId[id] = result.ok
                    ? { ok: true, count: countGrants(result.data?.permissions), locked: Boolean(result.data?.group?.locked) }
                    : { ok: false };
            });
            setGrants({ status: 'ready', byId });
        },
        [check],
    );

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([listGroups(), listUsers(), listAllTrash()]).then(([groups, users, trash]) => {
            if (mine !== seq.current) return;
            setNow(new Date());
            if (check(groups) || check(users) || check(trash)) {
                setState({ status: 'error', groups: [], users: [], error: null });
                return;
            }
            if (groups.ok && Array.isArray(groups.data) && users.ok && Array.isArray(users.data) && trash.ok) {
                const trashIds = new Set((trash.data.items || []).map((item) => Number(item.id)));
                setState({ status: 'ready', groups: groups.data, users: liveUsers(users.data, trashIds), error: null });
                fetchGrants(groups.data, mine);
            } else {
                const failed = [groups, users, trash].find((r) => !r.ok) || groups;
                setState({ status: 'error', groups: [], users: [], error: failed.error?.message || null });
            }
        });
    }, [check, fetchGrants]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const showPerm = grants.status !== 'forbidden';
    const permOf = useCallback((row) => grants.byId[String(row.id)] || null, [grants.byId]);
    const all = useMemo(() => withCounts(state.groups, state.users), [state.groups, state.users]);
    const filtered = useMemo(
        () => filterGroupRows(all, { q, status, perm: showPerm && grants.status === 'ready' ? perm : '' }, permOf),
        [all, q, status, perm, showPerm, grants.status, permOf],
    );
    const { page: current, rows } = pageOf(filtered, page, PAGE_SIZE);
    const isFiltered = Boolean(q.trim() || status || perm);

    const clearFilters = () => {
        setQ('');
        setPerm('');
        setStatus('');
        setPage(1);
    };

    const columns = [
        {
            key: 'name',
            header: g.colName,
            role: 'primary',
            width: showPerm ? '27%' : '31%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                        <Link href={ROUTES.edit(row.id)} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                            {row.name}
                        </Link>
                        {row.isSystemDefault ? <Badge icon={Lock}>{p.badgeSystem}</Badge> : null}
                    </span>
                    <span className="truncate font-code text-caption text-ink-3">{String(row.code || '').toLowerCase()}</span>
                </div>
            ),
        },
        { key: 'description', header: g.colDescription, width: showPerm ? '22%' : '28%', cell: (row) => <span className="block truncate text-body text-ink-2">{row.description}</span> },
        ...(showPerm ? [{ key: 'perm', header: g.colPerm, width: '13%', cell: (row) => <PermCell loading={grants.status === 'loading'} info={permOf(row)} /> }] : []),
        { key: 'members', header: g.colMembers, width: '8%', align: 'end', cell: (row) => <span className="text-body text-ink tabular-nums">{row.members.toLocaleString('th-TH')}</span> },
        {
            key: 'status',
            header: g.colStatus,
            role: 'status',
            width: '12%',
            cell: (row) =>
                row.isActive === false ? (
                    <StatusPill tone="neutral" icon={CircleOff}>
                        {g.statusInactive}
                    </StatusPill>
                ) : (
                    <StatusPill tone="success">{g.statusActive}</StatusPill>
                ),
        },
        {
            key: 'updated',
            header: g.colUpdated,
            width: '14%',
            cell: (row) => <span className="text-body text-ink-2 tabular-nums">{now ? lastLoginText(row.lastUpdatedAt, now) : formatThaiDate(row.lastUpdatedAt)}</span>,
        },
    ];

    const preview = async (row) => {
        const result = await startPreview(row.id);
        if (check(result)) return;
        if (!result.ok) toast.error(result.error?.message || p.previewFailed);
        else router.push('/admin-dashboard');
    };

    const rowMenu = (row) => {
        const info = permOf(row);
        const deleteReason = row.isSystemDefault ? g.deleteReasonSystem : row.members > 0 ? g.deleteReasonMembers(row.members) : undefined;
        return [
            { label: g.menuMembers, icon: Users, onSelect: () => router.push(ROUTES.detail(row.id)) },
            { label: g.menuEditPerms, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
            ...(PREVIEW_ENABLED && showPerm && !info?.locked ? [{ label: p.preview, icon: Eye, onSelect: () => preview(row) }] : []),
            { type: 'separator' },
            { label: g.menuDelete, icon: Trash2, tone: 'danger', disabled: Boolean(deleteReason), reason: deleteReason, onSelect: () => setDialog({ kind: 'delete', group: row }) },
        ];
    };

    const remove = async (group) => {
        const result = await deleteGroup(group.id);
        if (check(result)) {
            setDialog(null);
            return;
        }
        if (result.ok) {
            toast.success(g.deleted);
            setDialog(null);
            load();
            return;
        }
        if (result.error?.code === 'GROUP_HAS_MEMBERS') {
            setDialog({ kind: 'blocked', group });
            load();
            return;
        }
        setDialog(null);
        toast.error(result.error?.message || g.saveFailed);
    };

    const createButton = (size) => (
        <Link href={ROUTES.create} className={buttonClasses({ size })}>
            <Plus aria-hidden="true" size={size === 'sm' ? 16 : 18} />
            {g.createGroup}
        </Link>
    );

    const permOptions = [
        { value: '', label: g.filterAll },
        { value: 'with', label: g.permWith },
        { value: 'without', label: g.permWithout },
    ];
    const statusOptions = [
        { value: '', label: g.filterAll },
        { value: 'active', label: g.statusActive },
        { value: 'inactive', label: g.statusInactive },
    ];
    const count = state.status === 'ready' ? g.count(filtered.length) : ' ';

    return (
        <AdminShell user={user} title={g.pageTitle} actions={createButton('md')}>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="flex items-center gap-3 lg:w-[360px] lg:shrink-0">
                    <div className="min-w-0 flex-1">
                        <Input
                            type="search"
                            leadingIcon={Search}
                            aria-label={g.searchLabel}
                            placeholder={g.searchCodePlaceholder}
                            value={q}
                            maxLength={100}
                            onChange={(event) => {
                                setQ(event.target.value);
                                setPage(1);
                            }}
                        />
                    </div>
                    <Button
                        variant="secondary"
                        leadingIcon={Filter}
                        pill
                        className="sm:hidden"
                        aria-expanded={filtersOpen}
                        aria-controls="group-filters"
                        onClick={() => setFiltersOpen((open) => !open)}
                    >
                        {g.filters}
                    </Button>
                </div>
                <div id="group-filters" className={cx('grid grid-cols-1 gap-3 sm:grid sm:grid-cols-2 lg:flex lg:items-center', !filtersOpen && 'max-sm:hidden')}>
                    {showPerm ? (
                        <div className="lg:min-w-[136px]">
                            <Select
                                aria-label={g.filterPerm}
                                prefix={g.filterPerm}
                                options={permOptions}
                                value={perm}
                                onChange={(value) => {
                                    setPerm(value);
                                    setPage(1);
                                }}
                            />
                        </div>
                    ) : null}
                    <div className="lg:min-w-[136px]">
                        <Select
                            aria-label={g.filterStatus}
                            prefix={g.filterStatus}
                            options={statusOptions}
                            value={status}
                            onChange={(value) => {
                                setStatus(value);
                                setPage(1);
                            }}
                        />
                    </div>
                </div>
                <p className="m-0 text-body-sm text-ink-2 tabular-nums lg:ml-auto" aria-live="polite">
                    {count}
                </p>
            </div>

            <DataTable
                label={g.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.name}
                status={state.status}
                errorTitle={g.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={isFiltered}
                emptyTitle={g.emptyTitle}
                emptyAction={createButton('sm')}
                noResultsTitle={q.trim() ? g.noResults(q.trim()) : g.noResultsFiltered}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clearFilters}>
                        {q.trim() && !perm && !status ? g.clearSearch : g.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={6}
                footer={filtered.length > 0 && state.status === 'ready' ? <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} unit={g.unit} onPageChange={setPage} /> : null}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                icon={Trash2}
                title={dialog?.group ? g.deleteTitle(dialog.group.name) : ''}
                details={dialog?.group ? [{ label: g.blockedGroup, value: dialog.group.name }] : []}
                warning={g.deleteWarning}
                warningTone="danger"
                confirmLabel={g.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => remove(dialog.group)}
            />
            <DeleteBlockedDialog
                group={dialog?.kind === 'blocked' ? dialog.group : null}
                members={dialog?.kind === 'blocked' ? all.find((row) => row.id === dialog.group.id)?.members ?? dialog.group.members : 0}
                modules={dialog?.kind === 'blocked' ? permOf(dialog.group)?.count : undefined}
                onClose={() => setDialog(null)}
                onMembers={() => router.push(ROUTES.detail(dialog.group.id))}
            />
            {session.dialog}
        </AdminShell>
    );
}

/** "มีสิทธิ์ N" / "ทุกโมดูล" (ADMINISTRATOR) / "—". */
function PermCell({ loading, info }) {
    if (loading) return <Skeleton width={72} height={24} className="rounded-tag" />;
    if (!info) return <span className="text-body text-ink-3">{p.unsupported}</span>;
    if (!info.ok) {
        return (
            <span className="inline-flex items-center gap-1 text-caption text-danger-ink">
                <TriangleAlert aria-hidden="true" size={14} />
                {p.catalogueError}
            </span>
        );
    }
    if (info.locked) return <Badge icon={KeyRound}>{p.badgeAll}</Badge>;
    if (info.count > 0) {
        return (
            <Badge tone="info" icon={ShieldCheck}>
                {p.badgeGranted(info.count)}
            </Badge>
        );
    }
    return <span className="text-body text-ink-3">{p.unsupported}</span>;
}

/** R5.2: the server refused the delete because members were added meanwhile. */
function DeleteBlockedDialog({ group, members, modules, onClose, onMembers }) {
    if (!group) return null;
    const facts = [
        { label: g.blockedGroup, value: group.name },
        { label: g.blockedMembers, value: g.people(Number(members) || 0) },
        ...(typeof modules === 'number' ? [{ label: g.blockedPerms, value: g.modules(modules) }] : []),
    ];
    return (
        <Modal
            open
            onClose={onClose}
            size="md"
            tone="danger"
            icon={CircleAlert}
            title={g.blockedTitle(group.name)}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        {g.close}
                    </Button>
                    <Button leadingIcon={Users} onClick={onMembers}>
                        {g.viewMembers}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3 rounded-panel bg-subtle p-4">
                    {facts.map((fact) => (
                        <div key={fact.label} className="contents">
                            <dt className="text-body-sm text-ink-2">{fact.label}</dt>
                            <dd className="m-0 min-w-0 break-words text-body font-medium text-ink">{fact.value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="flex items-start gap-2.5 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                    <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{g.blockedWarning}</p>
                </div>
            </div>
        </Modal>
    );
}
