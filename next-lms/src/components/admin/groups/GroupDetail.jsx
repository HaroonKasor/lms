'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft, Eye, Pencil, Search, TriangleAlert, UserPlus } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, Modal, Pagination, Select, Skeleton, Tab, TabList, Tabs, buttonClasses, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { listAllTrash, listUsers, runSequential, updateUser } from '@/components/admin/users/api';
import { UserCell, UserStatusPill } from '@/components/admin/users/parts';
import { displayName, errorText, liveUsers, pageOf, roleOf, updatePayload } from '@/components/admin/users/rows';
import { u } from '@/components/admin/users/strings';
import { ROUTES, listGroups } from './api';
import GroupEditDialog from './GroupEditDialog';
import { candidatesFor, filterMembers, membersOf, summariseNames } from './rows';
import { g } from './strings';

const PICKER_LIMIT = 50;

/**
 * G3 group members (Figma 308:18538), add members G3b (308:19005).
 * Membership follows the role (one default group per role), so "add" moves
 * the picked users into this group's role, and the bulk action moves members
 * to another group. "นำออกจากกลุ่ม" and the auto-enrolment tab need API
 * support that does not exist yet (reported).
 */
export default function GroupDetail({ user: viewer, groupId }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', groups: [], users: [], error: null });
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { kind: 'add' } | { kind: 'move', users, clear } | { kind: 'edit' }
    const seq = useRef(0);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([listGroups(), listUsers(), listAllTrash()]).then(([groups, users, trash]) => {
            if (mine !== seq.current) return;
            if (check(groups) || check(users) || check(trash)) {
                setState({ status: 'error', groups: [], users: [], error: null });
                return;
            }
            if (groups.ok && Array.isArray(groups.data) && users.ok && Array.isArray(users.data) && trash.ok) {
                const trashIds = new Set((trash.data.items || []).map((item) => Number(item.id)));
                setState({ status: 'ready', groups: groups.data, users: liveUsers(users.data, trashIds), error: null });
            } else {
                const failed = [groups, users, trash].find((r) => !r.ok) || groups;
                setState({ status: 'error', groups: [], users: [], error: failed.error?.message || null });
            }
        });
    }, [check]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const group = state.groups.find((item) => String(item.id) === String(groupId)) || null;
    const members = useMemo(() => (group ? membersOf(state.users, group.code) : []), [group, state.users]);
    const shown = useMemo(() => filterMembers(members, q), [members, q]);
    const { page: current, rows } = pageOf(shown, page);
    const byId = useMemo(() => new Map(members.map((row) => [String(row.id), row])), [members]);
    const selfId = Number(viewer?.id);
    const others = state.groups.filter((item) => group && item.id !== group.id);

    const breadcrumb = <Breadcrumb items={[{ label: g.back, href: ROUTES.list }]} />;

    if (state.status !== 'ready' || !group) {
        let body;
        if (state.status === 'loading') body = <Skeleton height={320} className="rounded-card" />;
        else if (state.status === 'error') {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={g.membersError} message={state.error} onRetry={load} retryLabel={g.retry} />
                </div>
            );
        } else {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{g.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {g.back}
                    </Link>
                </div>
            );
        }
        return (
            <AdminShell user={viewer} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={g.pageTitle}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }

    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean).filter((row) => Number(row.id) !== selfId);

    const columns = [
        { key: 'name', header: g.colUser, role: 'primary', width: '34%', cell: (row) => <UserCell user={row} href={ROUTES.user(row.id)} /> },
        { key: 'email', header: g.colEmail, width: '32%', cell: (row) => <span className="block truncate text-body text-ink-2">{row.email}</span> },
        { key: 'role', header: u.colRole, width: '16%', cell: (row) => <span className="text-body text-ink">{u.role[roleOf(row)]}</span> },
        { key: 'status', header: g.colStatus, role: 'status', width: '18%', cell: (row) => <UserStatusPill user={row} /> },
    ];

    const rowMenu = (row) => [
        { label: g.menuView, icon: Eye, onSelect: () => router.push(ROUTES.user(row.id)) },
        ...(Number(row.id) === selfId || others.length === 0
            ? []
            : [{ label: g.menuMove, icon: ArrowRightLeft, onSelect: () => setDialog({ kind: 'move', users: [row] }) }]),
    ];

    const bulkActions = [
        {
            key: 'move',
            label: g.bulkMove,
            icon: ArrowRightLeft,
            disabled: (ids) => others.length === 0 || pick(ids).length === 0,
            onClick: (ids, { clear }) => setDialog({ kind: 'move', users: pick(ids), clear }),
        },
    ];

    // Moves `list` into `target` (role + its default group) one PUT at a time.
    async function moveInto(target, list, success) {
        const results = await runSequential(list, (row) =>
            updateUser(row.id, updatePayload(row, { role: String(target.roleCode || 'LEARNER').toUpperCase(), selectedGroups: [target.code] })),
        );
        if (results.some((r) => check(r.result))) {
            setDialog(null);
            return;
        }
        const done = results.filter((r) => r.result.ok).length;
        const failed = results.filter((r) => !r.result.ok);
        if (done) toast.success(success(done));
        if (failed.length) toast.error(g.failed(failed.length, errorText(failed[0].result)));
        setDialog(null);
        load();
    }

    return (
        <AdminShell
            user={viewer}
            activeHref={ROUTES.list}
            breadcrumb={breadcrumb}
            title={group.name}
            actions={
                <Button variant="secondary" leadingIcon={Pencil} onClick={() => setDialog({ kind: 'edit' })}>
                    {g.menuEdit}
                </Button>
            }
        >
            <Tabs value="members" onValueChange={() => {}} label={g.membersLabel}>
                <TabList>
                    <Tab value="members">
                        <span className="inline-flex items-center gap-2">
                            {g.tabMembers}
                            <span className="inline-flex min-w-6 items-center justify-center rounded-pill bg-brand-soft px-2 py-px text-caption font-medium text-brand-strong tabular-nums">
                                {members.length.toLocaleString('th-TH')}
                            </span>
                        </span>
                    </Tab>
                </TabList>
            </Tabs>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="w-full sm:w-[360px]">
                    <Input
                        type="search"
                        leadingIcon={Search}
                        aria-label={g.memberSearch}
                        placeholder={g.memberSearch}
                        value={q}
                        maxLength={100}
                        onChange={(event) => {
                            setQ(event.target.value);
                            setPage(1);
                        }}
                    />
                </div>
                <Button leadingIcon={UserPlus} className="sm:ml-auto" onClick={() => setDialog({ kind: 'add' })}>
                    {g.addMembers}
                </Button>
            </div>

            <DataTable
                label={g.membersLabel}
                columns={columns}
                rows={rows}
                rowLabel={displayName}
                status="ready"
                isFiltered={Boolean(q.trim())}
                emptyTitle={g.membersEmpty}
                emptyAction={
                    <Button size="sm" leadingIcon={UserPlus} onClick={() => setDialog({ kind: 'add' })}>
                        {g.addMembers}
                    </Button>
                }
                noResultsTitle={g.membersNoResults(q.trim())}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={() => setQ('')}>
                        {g.clearSearch}
                    </Button>
                }
                selectable
                bulkActions={bulkActions}
                resetKey={`${q}|${current}|${members.length}`}
                rowMenu={rowMenu}
                footer={shown.length > 0 ? <Pagination page={current} pageSize={20} total={shown.length} unit={u.unit} onPageChange={setPage} /> : null}
            />

            {dialog?.kind === 'add' ? (
                <AddMembersDialog
                    group={group}
                    candidates={candidatesFor(state.users, group.code, selfId)}
                    onClose={() => setDialog(null)}
                    onAdd={(picked) => moveInto(group, picked, g.added)}
                />
            ) : null}

            {dialog?.kind === 'move' ? (
                <MoveDialog
                    users={dialog.users}
                    targets={others}
                    onClose={() => setDialog(null)}
                    onMove={(target) => {
                        dialog.clear?.();
                        return moveInto(target, dialog.users, g.moved);
                    }}
                />
            ) : null}

            <GroupEditDialog group={dialog?.kind === 'edit' ? group : null} groups={state.groups} onClose={() => setDialog(null)} onSaved={load} check={check} />
            {session.dialog}
        </AdminShell>
    );
}

function AddMembersDialog({ group, candidates, onClose, onAdd }) {
    const [q, setQ] = useState('');
    const [picked, setPicked] = useState(() => new Set());
    const [pending, setPending] = useState(false);
    const lock = useRef(false);
    const matches = useMemo(() => filterMembers(candidates, q), [candidates, q]);
    const visible = matches.slice(0, PICKER_LIMIT);
    const roleName = g.role[String(group.roleCode || '').toUpperCase()] || g.role.LEARNER;

    const toggle = (id) =>
        setPicked((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const add = async () => {
        if (lock.current || picked.size === 0) return;
        lock.current = true;
        setPending(true);
        try {
            await onAdd(candidates.filter((row) => picked.has(String(row.id))));
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            dismissible={!pending}
            size="md"
            icon={UserPlus}
            title={g.addTitle(group.name)}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={pending}>
                        {g.cancel}
                    </Button>
                    <Button onClick={add} disabled={picked.size === 0} loading={pending}>
                        {g.addConfirm(picked.size)}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <Input type="search" leadingIcon={Search} aria-label={g.pickerSearch} placeholder={g.pickerSearch} value={q} maxLength={100} onChange={(event) => setQ(event.target.value)} />
                {candidates.length === 0 ? (
                    <p className="m-0 rounded-panel border border-line px-4 py-8 text-center text-body text-ink-2">{g.pickerEmpty}</p>
                ) : visible.length === 0 ? (
                    <p className="m-0 rounded-panel border border-line px-4 py-8 text-center text-body text-ink-2">{g.pickerNoResults}</p>
                ) : (
                    <ul aria-label={g.pickerLabel} className="m-0 max-h-[min(320px,45dvh)] list-none overflow-y-auto rounded-panel border border-line p-0">
                        {visible.map((row) => {
                            const id = String(row.id);
                            const on = picked.has(id);
                            return (
                                <li key={id} className={on ? 'border-b border-line-subtle bg-brand-soft last:border-b-0' : 'border-b border-line-subtle last:border-b-0'}>
                                    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
                                        <Checkbox checked={on} onChange={() => toggle(id)} aria-label={displayName(row)} disabled={pending} />
                                        <UserCell user={row} />
                                    </label>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {matches.length > PICKER_LIMIT ? <p className="m-0 text-caption text-ink-2">{g.pickerMore(matches.length - PICKER_LIMIT)}</p> : null}
                {picked.size > 0 ? (
                    <div className="flex items-start gap-2.5 rounded-tag border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                        <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                        <p className="m-0 min-w-0">{g.roleChange(roleName)}</p>
                    </div>
                ) : null}
            </div>
        </Modal>
    );
}

function MoveDialog({ users, targets, onClose, onMove }) {
    const [targetId, setTargetId] = useState(targets[0] ? String(targets[0].id) : null);
    const target = targets.find((item) => String(item.id) === targetId) || null;
    const roleName = target ? g.role[String(target.roleCode || '').toUpperCase()] || g.role.LEARNER : '';
    return (
        <ConfirmDialog
            open
            size="md"
            icon={ArrowRightLeft}
            title={g.moveTitle(users.length)}
            details={[{ label: g.moveUsers, value: summariseNames(users) }]}
            warning={target ? g.roleChange(roleName) : undefined}
            confirmLabel={g.moveConfirm(users.length)}
            onCancel={onClose}
            onConfirm={() => (target ? onMove(target) : undefined)}
        >
            <Field label={g.moveTo} required>
                <Select options={targets.map((item) => ({ value: String(item.id), label: item.name }))} value={targetId} onChange={setTargetId} placeholder={g.selectGroup} />
            </Field>
        </ConfirmDialog>
    );
}
