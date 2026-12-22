'use client';

import { useState } from 'react';
import { CircleX, Hourglass, Search, TriangleAlert } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Avatar, Badge, DataTable, Drawer, Input, Pagination, Select, StatusPill } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { d as dash } from '@/components/admin/dashboard/strings';
import { getAudit } from './api';
import { FilterBar, dateTime, useServerData, useUrlQuery } from './parts';
import { parseAuditQuery } from './query';
import { useLearnerNames } from './useOptions';
import { r } from './strings';

const PAGE_SIZE = 20;
const SEVERITY = {
    info: { tone: 'info', icon: Hourglass },
    warning: { tone: 'warning', icon: TriangleAlert },
    critical: { tone: 'danger', icon: CircleX },
};
export const auditParams = (query) => ({ q: query.q, action: query.action, entity: query.entity, page: query.page > 1 ? query.page : '' });

const label = (map, code) => map[String(code || '').toUpperCase()] || code || r.never;

/**
 * E1 บันทึกการใช้งาน (Figma 334:25368) + E2 drawer (334:25899), states E3.
 * GET /api/admin/audit (admin only; details are redacted by the server).
 * Not in the API yet (reported): a date filter, IP, and before/after values;
 * CSV export of the audit log.
 */
export default function AuditLog({ user, initial }) {
    const session = useSessionGuard();
    const { check } = session;
    const [query, update, setQuery] = useUrlQuery(initial, auditParams);
    const [searchText, setSearchText] = useState(initial.q);
    const [open, setOpen] = useState(null);
    const params = { page: query.page, limit: PAGE_SIZE, action: query.action, entity: query.entity, search: query.q };
    const list = useServerData(() => getAudit(params), { key: JSON.stringify(params), check });
    const items = Array.isArray(list.data?.items) ? list.data.items : [];
    const total = Number(list.data?.total) || 0;
    const filtered = Boolean(query.q || query.action || query.entity);
    const clear = () => {
        setSearchText('');
        setQuery(parseAuditQuery({}));
    };
    // Admin-only page: /api/users gives the actor's display name when the log row has none.
    const names = useLearnerNames({ admin: true });
    const actor = (row) => names.get(Number(row.actorUserId)) || row.actorUsername || row.actorEmail || r.actorUnknown(row.actorUserId);

    const columns = [
        { key: 'createdAt', header: r.colTime, width: '15%', cell: (row) => <span className="text-body text-ink tabular-nums">{dateTime(row.createdAt, { seconds: true })}</span> },
        {
            key: 'actor',
            header: r.colActorUser,
            role: 'primary',
            width: '18%',
            cell: (row) => (
                <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={actor(row)} size="sm" />
                    <span className="flex min-w-0 flex-col">
                        <span className="truncate text-body font-medium text-ink">{actor(row)}</span>
                        {row.actorEmail ? <span className="truncate text-caption text-ink-3">{row.actorEmail}</span> : null}
                    </span>
                </span>
            ),
        },
        { key: 'action', header: r.colAction, width: '13%', cell: (row) => <Badge>{label(dash.action, row.action)}</Badge> },
        {
            key: 'target',
            header: r.colTarget,
            width: '14%',
            cell: (row) => (
                <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body text-ink">{label(dash.entity, row.entity)}</span>
                    <span className="font-code text-caption text-ink-3">{row.entityId ? `#${row.entityId}` : r.never}</span>
                </span>
            ),
        },
        { key: 'message', header: r.colMessage, width: '28%', cell: (row) => <span className="line-clamp-2 text-body text-ink-2">{row.message}</span> },
        {
            key: 'severity',
            header: r.colLevel,
            role: 'status',
            width: '12%',
            cell: (row) => {
                const meta = SEVERITY[row.severity] || SEVERITY.info;
                return (
                    <StatusPill tone={meta.tone} icon={meta.icon}>
                        {r.severity[row.severity] || r.severity.info}
                    </StatusPill>
                );
            },
        },
    ];

    const actionOptions = [{ value: '', label: r.filterAll }, ...Object.entries(dash.action).map(([value, text]) => ({ value, label: text }))];
    const entityOptions = [{ value: '', label: r.filterAll }, ...Object.entries(dash.entity).map(([value, text]) => ({ value, label: text }))];

    return (
        <AdminShell user={user} title={r.auditTitle}>
            <FilterBar onClear={clear} canClear={filtered || Boolean(searchText)}>
                <div className="sm:col-span-2 xl:w-[320px]">
                    <Input
                        type="search"
                        leadingIcon={Search}
                        aria-label={r.auditSearch}
                        placeholder={r.auditSearch}
                        value={searchText}
                        maxLength={120}
                        onChange={(event) => setSearchText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') update({ q: searchText.trim().slice(0, 120) });
                        }}
                        onBlur={() => update({ q: searchText.trim().slice(0, 120) })}
                    />
                </div>
                <div className="xl:min-w-[180px]">
                    <Select aria-label={r.action} prefix={`${r.action}:`} options={actionOptions} value={query.action} onChange={(action) => update({ action })} />
                </div>
                <div className="xl:min-w-[180px]">
                    <Select aria-label={r.target} prefix={`${r.target}:`} options={entityOptions} value={query.entity} onChange={(entity) => update({ entity })} />
                </div>
            </FilterBar>

            <DataTable
                label={r.auditTable}
                columns={columns}
                rows={items}
                rowLabel={(row) => `${actor(row)} ${row.message}`}
                status={list.status}
                errorTitle={r.loadError}
                errorMessage={list.error}
                onRetry={list.reload}
                isFiltered={filtered}
                emptyTitle={r.emptyTitle}
                noResultsTitle={r.noResults(query.q)}
                onRowClick={(row) => setOpen(row)}
                footer={list.status === 'ready' && total > 0 ? <Pagination page={query.page} pageSize={PAGE_SIZE} total={total} unit={r.unit} onPageChange={(page) => update({ page })} /> : null}
            />

            <Drawer open={Boolean(open)} onClose={() => setOpen(null)} title={r.auditDetail}>
                {open ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3 text-body">
                            <dt className="text-body-sm text-ink-2">{r.colTime}</dt>
                            <dd className="m-0 text-ink tabular-nums">{dateTime(open.createdAt, { seconds: true })}</dd>
                            <dt className="text-body-sm text-ink-2">{r.colActorUser}</dt>
                            <dd className="m-0 break-words text-ink">{actor(open)}</dd>
                            <dt className="text-body-sm text-ink-2">{r.colAction}</dt>
                            <dd className="m-0 text-ink">{label(dash.action, open.action)}</dd>
                            <dt className="text-body-sm text-ink-2">{r.colTarget}</dt>
                            <dd className="m-0 text-ink">
                                {label(dash.entity, open.entity)} {open.entityId ? <span className="font-code text-body-sm text-ink-2">#{open.entityId}</span> : null}
                            </dd>
                            <dt className="text-body-sm text-ink-2">{r.colMessage}</dt>
                            <dd className="m-0 break-words text-ink">{open.message}</dd>
                            {open.request ? (
                                <>
                                    <dt className="text-body-sm text-ink-2">{r.request}</dt>
                                    <dd className="m-0 break-all font-code text-body-sm text-ink">
                                        {open.request.method} {open.request.path}
                                    </dd>
                                </>
                            ) : null}
                        </dl>
                        {open.details ? (
                            <div className="flex flex-col gap-2">
                                <h3 className="m-0 text-body font-semibold text-ink">{r.detailsJson}</h3>
                                <pre className="m-0 max-h-80 overflow-auto rounded-control border border-line bg-subtle p-3 font-code text-caption text-ink">{JSON.stringify(open.details, null, 2)}</pre>
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </Drawer>
            {session.dialog}
        </AdminShell>
    );
}
