'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleDot, CircleX, Hourglass, ShieldCheck, TriangleAlert, UserMinus, UserPlus } from 'lucide-react';
import { Badge, Button, Field, Modal, Select, StatusPill } from '@/components/ui';
import { addMember, getGroupPermissions, removeMember } from '@/components/admin/groups/api';
import { countGrants } from '@/components/admin/groups/permissions/matrix';
import { runSequential } from './api';
import { UserCell } from './parts';
import { bulkGroupPlan, bulkGroupOutcome } from './bulkGroups';
import { u } from './strings';

export const BULK_GROUP_LIMIT = 100;

/**
 * R4.2 / R4.3 (Figma 611:72268, 611:72584): add the selected users to a
 * group, or take them out of one. A pre-check lists who will be skipped and
 * why; the result lists every user with what happened, including demo
 * accounts the server refuses (403 DEMO_PROTECTED) and the permission-group
 * guard (403 ADMIN_ONLY). System role groups are not offered: their
 * membership follows the user's role.
 */
export default function BulkGroupDialog({ mode = 'add', users, groups, onClose, onDone, check }) {
    const adding = mode === 'add';
    const choices = (groups || []).filter((group) => !group.isSystemDefault);
    const [groupId, setGroupId] = useState(null);
    const [fetched, setFetched] = useState({ groupId: null, status: 'idle', count: 0 });
    const [phase, setPhase] = useState('pick'); // pick | running | done
    const [outcome, setOutcome] = useState([]);
    const lock = useRef(false);
    const list = users.slice(0, BULK_GROUP_LIMIT);
    const group = choices.find((item) => String(item.id) === String(groupId)) || null;

    useEffect(() => {
        if (!group) return undefined;
        let live = true;
        getGroupPermissions(group.id).then((result) => {
            if (!live || check?.(result)) return;
            if (result.ok) setFetched({ groupId: group.id, status: 'ready', count: countGrants(result.data?.permissions) });
            else setFetched({ groupId: group.id, status: result.status === 403 ? 'forbidden' : 'error', count: 0 });
        });
        return () => {
            live = false;
        };
    }, [group, check]);

    // The grants of the picked group ("loading" until its own answer arrives).
    const grants = group && fetched.groupId === group.id ? fetched : { status: group ? 'loading' : 'idle', count: 0 };
    const plan = group ? bulkGroupPlan(list, group.code, mode) : [];
    const todo = plan.filter((row) => row.action === 'run');
    const skipped = plan.length - todo.length;

    const start = async () => {
        if (lock.current || !group || todo.length === 0) return;
        lock.current = true;
        setPhase('running');
        try {
            const results = await runSequential(todo, (row) => (adding ? addMember(group.id, row.user.id) : removeMember(group.id, row.user.id)));
            if (results.some((r) => check?.(r.result))) {
                onClose();
                return;
            }
            setOutcome(bulkGroupOutcome(plan, results));
            setPhase('done');
        } finally {
            lock.current = false;
        }
    };

    const finish = () => {
        onDone?.();
        onClose();
    };

    if (phase === 'done') {
        const done = outcome.filter((row) => row.state === 'done').length;
        const skippedNow = outcome.filter((row) => row.state === 'skip').length;
        return (
            <Modal
                open
                onClose={finish}
                size="md"
                icon={CircleCheck}
                title={adding ? u.bulkAddedTitle(done, outcome.length) : u.bulkRemovedTitle(done, outcome.length)}
                footer={<Button onClick={finish}>{u.close}</Button>}
            >
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-body font-medium text-ink">{group?.name}</span>
                        <span className="shrink-0 text-body-sm text-ink-2 tabular-nums">{adding ? u.bulkAddedCount(done, skippedNow) : u.bulkRemovedCount(done, skippedNow)}</span>
                    </div>
                    <UserList rows={outcome} adding={adding} />
                </div>
            </Modal>
        );
    }

    const running = phase === 'running';
    const options = choices.map((item) => ({ value: String(item.id), label: item.name }));

    return (
        <Modal
            open
            onClose={onClose}
            dismissible={!running}
            size="md"
            icon={adding ? UserPlus : UserMinus}
            title={adding ? u.bulkAddTitle(list.length) : u.bulkRemoveTitle(list.length)}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={running}>
                        {u.cancel}
                    </Button>
                    <Button onClick={start} loading={running} disabled={!group || todo.length === 0}>
                        {adding ? u.bulkAddConfirm(group ? todo.length : list.length) : u.bulkRemoveConfirm(group ? todo.length : list.length)}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                <div className="flex items-end gap-3">
                    <div className="min-w-0 flex-1">
                        <Field label={u.groupLabel} required>
                            <Select options={options} value={groupId} onChange={setGroupId} placeholder={u.selectGroup} disabled={running} />
                        </Field>
                    </div>
                    {group && grants.status === 'ready' && grants.count > 0 ? (
                        <span className="mb-2 shrink-0">
                            <Badge tone="info" icon={ShieldCheck}>
                                {u.groupGrants(grants.count)}
                            </Badge>
                        </span>
                    ) : null}
                </div>

                {group ? (
                    <>
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-body-sm font-medium text-ink">{u.bulkSelected(list.length)}</span>
                            <span className="text-body-sm text-ink-2 tabular-nums">{adding ? u.bulkWillAdd(todo.length, skipped) : u.bulkWillRemove(todo.length, skipped)}</span>
                        </div>
                        <UserList rows={plan.map((row) => ({ ...row, state: row.action === 'run' ? 'pending' : 'skip' }))} adding={adding} />
                        {grants.status === 'ready' && grants.count > 0 ? (
                            <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                                <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                                <p className="m-0 min-w-0">{adding ? u.bulkAddGrantsWarning(grants.count) : u.bulkRemoveGrantsWarning(grants.count)}</p>
                            </div>
                        ) : null}
                    </>
                ) : null}
            </div>
        </Modal>
    );
}

const STATE_META = {
    pending: { tone: 'info', icon: Hourglass },
    done: { tone: 'success', icon: CircleCheck },
    already: { tone: 'neutral', icon: CircleDot },
    refused: { tone: 'warning', icon: TriangleAlert },
    failed: { tone: 'danger', icon: CircleX },
};

function UserList({ rows, adding }) {
    return (
        <ul className="m-0 max-h-[min(320px,45dvh)] list-none overflow-y-auto rounded-panel border border-line p-0">
            {rows.map((row) => {
                const kind = row.state === 'skip' ? (row.reason === 'already' || row.reason === 'notMember' ? 'already' : 'refused') : row.state;
                const meta = STATE_META[kind] || STATE_META.pending;
                const label = row.state === 'pending' ? (adding ? u.willAdd : u.willRemove) : row.state === 'done' ? (adding ? u.added : u.removed) : row.state === 'failed' ? u.failedShort : u.skip;
                const reason = row.state === 'skip' || row.state === 'failed' ? row.message || u.skipReason[row.reason] : '';
                return (
                    <li key={row.user.id} className="flex items-center gap-3 border-b border-line-subtle px-3 py-2.5 last:border-b-0">
                        <div className="min-w-0 flex-1">
                            <UserCell user={row.user} />
                            {reason ? <p className="m-0 mt-0.5 pl-11 text-caption text-warn-ink">{reason}</p> : null}
                        </div>
                        <StatusPill tone={meta.tone} icon={meta.icon}>
                            {label}
                        </StatusPill>
                    </li>
                );
            })}
        </ul>
    );
}
