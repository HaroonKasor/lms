'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, Pause, Pencil, Play, Plus, RotateCcw, Search, Trash2, Upload, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Pagination, Select, StatusPill, buttonClasses, cx, formatThaiDate, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, listAllTrash, listGroups, listUsers, reopenUser, restoreUser, purgeUser, runSequential, trashUser, updateUser } from './api';
import { UserCell, UserStatusPill } from './parts';
import BulkGroupDialog from './BulkGroupDialog';
import {
    PAGE_SIZE,
    ROLES,
    STATUSES,
    canActivate,
    canSuspend,
    displayName,
    errorText,
    filterTrash,
    filterUsers,
    isFiltered,
    lastLoginText,
    liveUsers,
    pageOf,
    parseQuery,
    queryToSearch,
    roleOf,
    statusOf,
    summariseNames,
    updatePayload,
} from './rows';
import { u } from './strings';

const toSet = (items) => new Set((items || []).map((item) => Number(item.id)));

/**
 * U1 users list (Figma 299:13907; states U6a–U6d 306:16921 / 17229 / 17636 /
 * 17931), bulk suspend U5a (306:15797) and the 30-day trash (status filter
 * "ถังขยะ"): restore, or purge now with the e-mail typed to confirm.
 */
export default function UserListView({ user, params }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const [query, setQuery] = useState(() => parseQuery(params));
    const [searchText, setSearchText] = useState(query.q);
    const [state, setState] = useState({ status: 'loading', users: [], trash: [], error: null });
    const [groups, setGroups] = useState([]);
    const [now, setNow] = useState(null);
    const [dialog, setDialog] = useState(null); // { kind, users, clear? }
    const loadSeq = useRef(0);
    const { check } = session;

    const apply = useCallback((seq, [users, trash, groupList]) => {
        if (seq !== loadSeq.current) return;
        setNow(new Date());
        if (groupList.ok && Array.isArray(groupList.data)) setGroups(groupList.data);
        if (check(users) || check(trash)) {
            setState({ status: 'error', users: [], trash: [], error: null });
            return;
        }
        if (users.ok && Array.isArray(users.data) && trash.ok) {
            const trashItems = trash.data.items;
            setState({ status: 'ready', users: liveUsers(users.data, toSet(trashItems)), trash: trashItems, error: null });
        } else {
            const failed = users.ok ? trash : users;
            setState({ status: 'error', users: [], trash: [], error: failed.error?.message || null });
        }
    }, [check]);

    const fetchAll = useCallback(() => {
        loadSeq.current += 1;
        const seq = loadSeq.current;
        return Promise.all([listUsers(), listAllTrash(), listGroups()]).then((result) => apply(seq, result));
    }, [apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const updateQuery = useCallback((patch) => {
        setQuery((prev) => {
            const next = { ...prev, ...patch };
            if (!('page' in patch)) next.page = 1;
            return next;
        });
    }, []);

    useEffect(() => {
        const next = `${ROUTES.list}${queryToSearch(query)}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => updateQuery({ q: searchText.slice(0, 100) }), 250);
        return () => clearTimeout(timer);
    }, [searchText, query.q, updateQuery]);

    const trashMode = query.status === 'trash';
    const groupName = useMemo(() => new Map(groups.map((group) => [group.code, group.name])), [groups]);
    const filtered = useMemo(
        () => (trashMode ? filterTrash(state.trash, query) : filterUsers(state.users, query)),
        [trashMode, state.trash, state.users, query],
    );
    const { page, rows } = pageOf(filtered, query.page);
    const byId = useMemo(() => new Map(state.users.map((row) => [String(row.id), row])), [state.users]);
    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);
    const selfId = Number(user?.id);

    const clearFilters = () => {
        setSearchText('');
        updateQuery({ q: '', role: '', group: '', status: trashMode ? 'trash' : '' });
    };

    const roleOptions = [{ value: '', label: u.filterAll }, ...ROLES.map((value) => ({ value, label: u.role[value] }))];
    const groupOptions = [{ value: '', label: u.filterAll }, ...groups.map((group) => ({ value: group.code, label: group.name }))];
    const statusOptions = [{ value: '', label: u.filterAll }, ...STATUSES.map((value) => ({ value, label: u.status[value] }))];

    const userColumns = [
        {
            key: 'name',
            header: u.colUser,
            role: 'primary',
            width: '26%',
            sortable: true,
            cell: (row) => <UserCell user={row} href={ROUTES.detail(row.id)} />,
        },
        { key: 'email', header: u.colEmail, width: '24%', cell: (row) => <span className="block truncate text-body text-ink-2">{row.email}</span> },
        { key: 'role', header: u.colRole, width: '11%', cell: (row) => <span className="text-body text-ink">{u.role[roleOf(row)]}</span> },
        {
            key: 'group',
            header: u.colGroup,
            width: '12%',
            cell: (row) => <span className="block truncate text-body text-ink">{(row.groups || []).map((code) => groupName.get(code) || code).join(', ') || u.never}</span>,
        },
        { key: 'status', header: u.colStatus, role: 'status', width: '12%', cell: (row) => <UserStatusPill user={row} /> },
        {
            key: 'lastLogin',
            header: u.colLastLogin,
            width: '15%',
            sortable: true,
            cell: (row) => <span className="text-body text-ink-2 tabular-nums">{now ? lastLoginText(row.updatedAt, now) : ''}</span>,
        },
    ];

    const trashColumns = [
        {
            key: 'name',
            header: u.colUser,
            role: 'primary',
            width: '34%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-medium text-ink">{row.name}</span>
                    <span className="truncate text-caption text-ink-3">{row.email}</span>
                </div>
            ),
        },
        { key: 'role', header: u.colRole, width: '16%', cell: (row) => <span className="text-body text-ink">{u.role[String(row.role || '').toLowerCase()] || u.role.learner}</span> },
        { key: 'deletedAt', header: u.colDeletedAt, width: '22%', cell: (row) => <span className="text-body text-ink-2 tabular-nums">{formatThaiDate(row.deletedAt)}</span> },
        {
            key: 'daysLeft',
            header: u.colDaysLeft,
            role: 'status',
            width: '20%',
            cell: (row) => (
                <StatusPill tone={Number(row.daysLeft) <= 7 ? 'warning' : 'neutral'} icon={Trash2}>
                    {u.daysLeft(Number(row.daysLeft) || 0)}
                </StatusPill>
            ),
        },
    ];

    const userMenu = (row) => {
        const status = statusOf(row);
        const self = Number(row.id) === selfId;
        const items = [
            { label: u.menuView, icon: Eye, onSelect: () => router.push(ROUTES.detail(row.id)) },
            ...(status === 'closed' ? [] : [{ label: u.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) }]),
        ];
        if (!self) {
            items.push({ type: 'separator' });
            if (status === 'closed') items.push({ label: u.menuReopen, icon: UserCheck, onSelect: () => setDialog({ kind: 'reopen', users: [row] }) });
            else if (canActivate(row)) items.push({ label: u.menuActivate, icon: Play, onSelect: () => setDialog({ kind: 'activate', users: [row] }) });
            else items.push({ label: u.menuSuspend, icon: Pause, onSelect: () => setDialog({ kind: 'suspend', users: [row] }) });
            items.push({ label: u.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ kind: 'delete', users: [row] }) });
        }
        return items;
    };

    const trashMenu = (row) => [
        { label: u.menuRestore, icon: RotateCcw, onSelect: () => setDialog({ kind: 'restore', users: [row] }) },
        { type: 'separator' },
        { label: u.menuPurge, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ kind: 'purge', users: [row] }) },
    ];

    const notSelf = (list) => list.filter((row) => Number(row.id) !== selfId);
    const customGroups = groups.some((group) => !group.isSystemDefault);
    const bulkActions = [
        {
            key: 'group-add',
            label: u.bulkAddGroup,
            icon: UserPlus,
            disabled: (ids) => !customGroups || pick(ids).length === 0,
            onClick: (ids, { clear }) => setDialog({ kind: 'group-add', users: pick(ids), clear }),
        },
        {
            key: 'group-remove',
            label: u.bulkRemoveGroup,
            icon: UserMinus,
            disabled: (ids) => !customGroups || pick(ids).length === 0,
            onClick: (ids, { clear }) => setDialog({ kind: 'group-remove', users: pick(ids), clear }),
        },
        {
            key: 'suspend',
            label: u.bulkSuspend,
            icon: Pause,
            disabled: (ids) => !notSelf(pick(ids)).some(canSuspend),
            onClick: (ids, { clear }) => setDialog({ kind: 'suspend', users: pick(ids), clear }),
        },
        {
            key: 'activate',
            label: u.bulkActivate,
            icon: Play,
            disabled: (ids) => !pick(ids).some(canActivate),
            onClick: (ids, { clear }) => setDialog({ kind: 'activate', users: pick(ids), clear }),
        },
    ];

    const closeDialog = () => setDialog(null);

    // The dialog state is passed in, never read from the closure (React Compiler).
    async function runStatus(kind, current) {
        const list = current?.users || [];
        const eligible = kind === 'suspend' ? notSelf(list).filter(canSuspend) : list.filter(canActivate);
        const status = kind === 'suspend' ? 'suspended' : 'active';
        const results = await runSequential(eligible, (row) => updateUser(row.id, updatePayload(row, { status })));
        if (results.some((r) => check(r.result))) {
            closeDialog();
            return;
        }
        const done = results.filter((r) => r.result.ok).length;
        const failed = results.filter((r) => !r.result.ok);
        if (done) toast.success(kind === 'suspend' ? u.suspended(done) : u.activated(done));
        if (failed.length) toast.error(u.bulkFailed(failed.length, errorText(failed[0].result)));
        current?.clear?.();
        closeDialog();
        load();
    }

    async function runOne(kind, current, extra) {
        const row = current?.users?.[0];
        if (!row) return;
        const call = { delete: trashUser, restore: restoreUser, reopen: reopenUser, purge: (id) => purgeUser(id, extra) }[kind];
        const result = await call(row.id);
        if (check(result)) {
            closeDialog();
            return;
        }
        if (!result.ok) {
            toast.error(errorText(result));
            if (result.status === 404 || result.status === 409) {
                closeDialog();
                load();
            }
            return;
        }
        toast.success({ delete: u.deleted, restore: u.restored, reopen: u.reopened, purge: u.purged }[kind]);
        closeDialog();
        load();
    }

    const dialogUsers = dialog?.users || [];
    const one = dialogUsers[0];
    const suspendable = notSelf(dialogUsers).filter(canSuspend);
    const activatable = dialogUsers.filter(canActivate);
    const skippedSuspend = dialogUsers.length - suspendable.length;
    const skippedActivate = dialogUsers.length - activatable.length;

    return (
        <AdminShell
            user={user}
            activeHref={ROUTES.list}
            title={u.pageTitle}
            actions={
                <div className="flex flex-wrap items-center gap-2">
                    <Link href={ROUTES.importCsv} className={buttonClasses({ variant: 'secondary' })}>
                        <Upload aria-hidden="true" size={18} />
                        {u.importCsv}
                    </Link>
                    <Link href={ROUTES.create} className={buttonClasses({ variant: 'primary' })}>
                        <Plus aria-hidden="true" size={18} />
                        {u.addUser}
                    </Link>
                </div>
            }
        >
            <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-elev-xs xl:flex-row xl:items-center">
                <div className="w-full xl:w-[360px] xl:shrink-0">
                    <Input
                        type="search"
                        leadingIcon={Search}
                        aria-label={u.searchLabel}
                        placeholder={u.searchPlaceholder}
                        value={searchText}
                        maxLength={100}
                        onChange={(event) => setSearchText(event.target.value)}
                    />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:flex xl:flex-1 xl:items-center">
                    <div className="xl:min-w-[136px] xl:shrink-0">
                        <Select aria-label={u.filterRole} prefix={u.filterRole} options={roleOptions} value={query.role} onChange={(value) => updateQuery({ role: value })} />
                    </div>
                    <div className={cx('xl:min-w-[136px] xl:shrink-0', trashMode && 'hidden')}>
                        <Select aria-label={u.filterGroup} prefix={u.filterGroup} options={groupOptions} value={query.group} onChange={(value) => updateQuery({ group: value })} />
                    </div>
                    <div className="xl:min-w-[148px] xl:shrink-0">
                        <Select aria-label={u.filterStatus} prefix={u.filterStatus} options={statusOptions} value={query.status} onChange={(value) => updateQuery({ status: value })} />
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:col-span-3 xl:ml-auto">
                        <p className="m-0 text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                            {state.status === 'ready' ? u.count(filtered.length) : ' '}
                        </p>
                        <Button variant="ghost" size="sm" onClick={clearFilters} disabled={!isFiltered(query) && !searchText}>
                            {u.clearFilters}
                        </Button>
                    </div>
                </div>
            </div>

            {trashMode ? (
                <DataTable
                    key="trash"
                    label={u.trashTableLabel}
                    columns={trashColumns}
                    rows={rows}
                    rowLabel={(row) => row.name}
                    status={state.status}
                    errorTitle={u.trashLoadError}
                    errorMessage={state.error}
                    onRetry={load}
                    isFiltered={Boolean(query.q || query.role)}
                    emptyTitle={u.trashEmpty}
                    noResultsTitle={u.noResults(query.q)}
                    noResultsAction={
                        <Button size="sm" variant="secondary" onClick={clearFilters}>
                            {u.clearFilters}
                        </Button>
                    }
                    rowMenu={trashMenu}
                    footer={
                        state.status === 'ready' && filtered.length > 0 ? (
                            <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} unit={u.unit} onPageChange={(next) => updateQuery({ page: next })} />
                        ) : null
                    }
                />
            ) : (
                <DataTable
                    key="users"
                    label={u.tableLabel}
                    columns={userColumns}
                    rows={rows}
                    rowLabel={displayName}
                    status={state.status}
                    errorTitle={u.loadError}
                    errorMessage={state.error}
                    onRetry={load}
                    isFiltered={isFiltered(query)}
                    emptyTitle={u.emptyTitle}
                    emptyAction={
                        <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                            <Plus aria-hidden="true" size={16} />
                            {u.emptyAction}
                        </Link>
                    }
                    noResultsTitle={u.noResults(query.q)}
                    noResultsAction={
                        <Button size="sm" variant="secondary" onClick={clearFilters}>
                            {u.clearFilters}
                        </Button>
                    }
                    sort={query.sort}
                    onSortChange={(sort) => updateQuery({ sort })}
                    selectable
                    bulkActions={bulkActions}
                    resetKey={`${queryToSearch(query)}|${state.status}`}
                    rowMenu={userMenu}
                    footer={
                        state.status === 'ready' && filtered.length > 0 ? (
                            <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} unit={u.unit} onPageChange={(next) => updateQuery({ page: next })} />
                        ) : null
                    }
                />
            )}

            <ConfirmDialog
                open={dialog?.kind === 'suspend'}
                tone="danger"
                icon={Pause}
                size="md"
                title={u.suspendTitle(suspendable.length)}
                details={[
                    { label: u.detailUsers, value: summariseNames(suspendable) },
                    { label: u.detailEffect, value: u.suspendEffect },
                    { label: u.detailLearning, value: u.learningKept },
                    ...(skippedSuspend > 0 ? [{ label: u.skippedNote, value: u.skipped(skippedSuspend, u.alreadySuspended) }] : []),
                ]}
                warning={u.suspendWarning}
                confirmLabel={u.suspendConfirm(suspendable.length)}
                onCancel={closeDialog}
                onConfirm={() => runStatus('suspend', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'activate'}
                icon={Play}
                size="md"
                title={u.activateTitle(activatable.length)}
                details={[
                    { label: u.detailUsers, value: summariseNames(activatable) },
                    { label: u.detailEffect, value: u.activateEffect },
                    ...(skippedActivate > 0 ? [{ label: u.skippedNote, value: u.skipped(skippedActivate, u.alreadyActive) }] : []),
                ]}
                confirmLabel={u.activateConfirm(activatable.length)}
                onCancel={closeDialog}
                onConfirm={() => runStatus('activate', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                size="md"
                title={u.deleteTitle(one ? displayName(one) : '')}
                details={one ? [
                    { label: u.detailUsers, value: `${displayName(one)} · ${one.email}` },
                    { label: u.detailAfter, value: u.deleteEffect },
                    { label: u.detailKeep, value: u.deleteKeep },
                ] : []}
                warning={u.deleteWarning}
                confirmLabel={u.deleteConfirm}
                onCancel={closeDialog}
                onConfirm={() => runOne('delete', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'reopen'}
                icon={UserCheck}
                size="md"
                title={u.reopenTitle(one ? displayName(one) : '')}
                details={one ? [
                    { label: u.detailUsers, value: `${displayName(one)} · ${one.email}` },
                    { label: u.detailEffect, value: u.reopenEffect },
                ] : []}
                confirmLabel={u.reopenConfirm}
                onCancel={closeDialog}
                onConfirm={() => runOne('reopen', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'restore'}
                icon={RotateCcw}
                size="md"
                title={u.restoreTitle(one?.name || '')}
                details={one ? [
                    { label: u.detailUsers, value: `${one.name} · ${one.email}` },
                    { label: u.detailEffect, value: u.restoreEffect },
                ] : []}
                confirmLabel={u.restoreConfirm}
                onCancel={closeDialog}
                onConfirm={() => runOne('restore', dialog)}
            />

            {dialog?.kind === 'purge' && one ? (
                <ConfirmDialog
                    key={`purge-${one.id}`}
                    open
                    tone="danger"
                    size="md"
                    title={u.purgeTitle(one.name)}
                    details={[
                        { label: u.detailUsers, value: `${one.name} · ${one.email}` },
                        { label: u.detailAfter, value: u.purgeEffect },
                    ]}
                    warning={u.purgeWarning}
                    warningTone="danger"
                    confirmText={one.email}
                    confirmLabel={u.purgeConfirm}
                    onCancel={closeDialog}
                    onConfirm={() => runOne('purge', dialog, one.email)}
                />
            ) : null}

            {dialog?.kind === 'group-add' || dialog?.kind === 'group-remove' ? (
                <BulkGroupDialog
                    mode={dialog.kind === 'group-add' ? 'add' : 'remove'}
                    users={dialog.users}
                    groups={groups}
                    check={check}
                    onClose={closeDialog}
                    onDone={() => {
                        dialog.clear?.();
                        load();
                    }}
                />
            ) : null}
            {session.dialog}
        </AdminShell>
    );
}
