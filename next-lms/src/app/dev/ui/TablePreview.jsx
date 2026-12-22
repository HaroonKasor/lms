'use client';

import { useState } from 'react';
import { Archive, ExternalLink, Pencil, Plus, Search, Send, Trash2 } from 'lucide-react';
import {
    Badge,
    Button,
    ConfirmDialog,
    DataTable,
    Drawer,
    Input,
    Pagination,
    StatusPill,
    Tab,
    TabList,
    Tabs,
    useToast,
} from '@/components/ui';
import { Section } from './parts';
import { copy0b as c, demoCourses, formatDate } from './demoData';

const PAGE_SIZES = [8, 16, 32];

function compare(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (a instanceof Date && b instanceof Date) return a - b;
    return String(a).localeCompare(String(b), 'th', { numeric: true });
}

const SORT_VALUE = {
    code: (r) => r.code,
    name: (r) => r.name,
    status: (r) => r.status.label,
    learners: (r) => r.learners,
    updated: (r) => r.updated,
};

export default function TablePreview() {
    const toast = useToast();
    const [state, setState] = useState('ready');
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState({ key: 'updated', direction: 'desc' });
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(8);
    const [confirm, setConfirm] = useState(null); // { ids, clear } | { row }
    const [detail, setDetail] = useState(null);

    const q = query.trim().toLocaleLowerCase('th');
    const source = state === 'empty' ? [] : demoCourses;
    const filtered = q ? source.filter((r) => r.name.toLocaleLowerCase('th').includes(q) || r.code.toLowerCase().includes(q)) : source;
    const sorted = [...filtered].sort((a, b) => compare(SORT_VALUE[sort.key](a), SORT_VALUE[sort.key](b)) * (sort.direction === 'desc' ? -1 : 1));
    const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
    const current = Math.min(page, pageCount);
    const rows = sorted.slice((current - 1) * pageSize, current * pageSize);
    const byId = new Map(demoCourses.map((r) => [r.id, r]));

    const columns = [
        { key: 'code', header: c.columns.code, width: '12%', sortable: true, cell: (r) => <span className="tabular-nums">{r.code}</span> },
        { key: 'name', header: c.columns.name, width: '34%', sortable: true, role: 'primary', cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'type', header: c.columns.type, width: '14%', cell: (r) => <Badge tone={r.type.tone}>{r.type.label}</Badge> },
        { key: 'status', header: c.columns.status, width: '16%', sortable: true, role: 'status', cell: (r) => <StatusPill tone={r.status.tone}>{r.status.label}</StatusPill> },
        { key: 'learners', header: c.columns.learners, width: '10%', sortable: true, align: 'end', cell: (r) => r.learners.toLocaleString('th-TH') },
        { key: 'updated', header: c.columns.updated, width: '14%', sortable: true, cell: (r) => formatDate(r.updated) },
    ];

    const askDelete = (ids, clear) => setConfirm({ ids, clear });
    const learnersOf = (ids) => ids.reduce((sum, id) => sum + (byId.get(id)?.learners || 0), 0);

    return (
        <Section id="sec-table" title={c.tableTitle}>
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="w-full sm:w-[320px]">
                        <Input
                            type="search"
                            leadingIcon={Search}
                            aria-label={c.search}
                            placeholder={c.search}
                            value={query}
                            onChange={(event) => {
                                setQuery(event.target.value);
                                setPage(1);
                            }}
                        />
                    </div>
                    <Tabs value={state} onValueChange={setState} variant="segment" label={c.stateLabel}>
                        <TabList>
                            {Object.entries(c.states).map(([key, label]) => (
                                <Tab key={key} value={key}>{label}</Tab>
                            ))}
                        </TabList>
                    </Tabs>
                </div>

                <DataTable
                    label={c.tableLabel}
                    columns={columns}
                    rows={rows}
                    getRowId={(r) => r.id}
                    rowLabel={(r) => r.name}
                    status={state === 'loading' ? 'loading' : state === 'error' ? 'error' : 'ready'}
                    errorMessage={c.errorMessage}
                    onRetry={() => setState('ready')}
                    isFiltered={Boolean(q)}
                    emptyTitle={c.emptyTitle}
                    emptyAction={<Button size="sm" leadingIcon={Plus}>{c.addCourse}</Button>}
                    noResultsTitle={c.noResults(query.trim())}
                    noResultsAction={
                        <Button size="sm" variant="secondary" onClick={() => setQuery('')}>
                            {c.clearFilters}
                        </Button>
                    }
                    sort={sort}
                    onSortChange={(next) => {
                        setSort(next);
                        setPage(1);
                    }}
                    selectable
                    resetKey={`${q}|${current}|${pageSize}|${sort.key}:${sort.direction}|${state}`}
                    bulkActions={[
                        {
                            label: c.bulkPublish,
                            icon: Send,
                            disabled: (ids) => ids.some((id) => byId.get(id)?.status.value === 'archived'),
                            onClick: (ids, { clear }) => {
                                toast.success(c.published(ids.length));
                                clear();
                            },
                        },
                        {
                            label: c.bulkArchive,
                            icon: Archive,
                            onClick: (ids, { clear }) => {
                                toast.success(c.archived(ids.length));
                                clear();
                            },
                        },
                        { label: c.bulkDelete, icon: Trash2, tone: 'danger', onClick: (ids, { clear }) => askDelete(ids, clear) },
                    ]}
                    rowMenu={(row) => [
                        { label: c.menuEdit, icon: Pencil, onSelect: () => toast.info(c.opened(row.name)) },
                        { label: c.menuView, icon: ExternalLink, onSelect: () => setDetail(row) },
                        {
                            label: c.menuArchive,
                            icon: Archive,
                            disabled: row.learners > 300,
                            reason: c.menuArchiveReason,
                            onSelect: () => toast.success(c.archived(1)),
                        },
                        { type: 'separator' },
                        { label: c.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => askDelete([row.id], null) },
                    ]}
                    onRowClick={(row) => setDetail(row)}
                    footer={
                        state === 'ready' && rows.length > 0 ? (
                            <Pagination
                                page={current}
                                pageSize={pageSize}
                                total={sorted.length}
                                unit={c.unit}
                                onPageChange={setPage}
                                pageSizeOptions={PAGE_SIZES}
                                onPageSizeChange={(n) => {
                                    setPageSize(n);
                                    setPage(1);
                                }}
                            />
                        ) : null
                    }
                />
            </div>

            <ConfirmDialog
                open={Boolean(confirm)}
                tone="danger"
                title={confirm ? c.deleteTitle(confirm.ids.length) : ''}
                details={
                    confirm
                        ? [
                              { label: c.detailsCourses, value: confirm.ids.map((id) => byId.get(id)?.code).join(', ') },
                              { label: c.detailsLearners, value: c.learnersCount(learnersOf(confirm.ids)) },
                          ]
                        : []
                }
                warning={c.deleteWarning}
                confirmLabel={confirm ? c.deleteLabel(confirm.ids.length) : ''}
                onCancel={() => setConfirm(null)}
                onConfirm={() => {
                    toast.success(c.deleteDone(confirm.ids.length));
                    confirm.clear?.();
                    setConfirm(null);
                }}
            />

            <Drawer open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name}>
                {detail ? (
                    <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-3 text-body">
                        <dt className="text-ink-3">{c.columns.code}</dt>
                        <dd className="m-0 text-ink">{detail.code}</dd>
                        <dt className="text-ink-3">{c.columns.type}</dt>
                        <dd className="m-0"><Badge tone={detail.type.tone}>{detail.type.label}</Badge></dd>
                        <dt className="text-ink-3">{c.columns.status}</dt>
                        <dd className="m-0"><StatusPill tone={detail.status.tone}>{detail.status.label}</StatusPill></dd>
                        <dt className="text-ink-3">{c.columns.learners}</dt>
                        <dd className="m-0 text-ink tabular-nums">{detail.learners.toLocaleString('th-TH')}</dd>
                        <dt className="text-ink-3">{c.columns.updated}</dt>
                        <dd className="m-0 text-ink">{formatDate(detail.updated)}</dd>
                    </dl>
                ) : null}
            </Drawer>
        </Section>
    );
}
