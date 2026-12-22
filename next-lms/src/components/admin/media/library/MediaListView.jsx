'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Captions, Pencil, Plus, Search, Trash2, TriangleAlert } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Modal, Pagination, Select, Switch, useToast } from '@/components/ui';
import { shortThaiDate } from '@/components/admin/rounds/model';
import { MEDIA_ROUTES, deleteMediaItem, listMediaCategories, listMediaItems, loadUsage, toggleMediaItem } from '../api';
import { MediaThumb, TranscriptPill, TypeTag } from '../common';
import { mediaErrorText, windowText } from '../model';
import { m } from '../strings';

const PAGE_SIZE = 20;
const TYPES = new Set(['YOUTUBE', 'MP4']);
const STATUSES = new Set(['active', 'inactive']);

export function parseMediaQuery(params) {
    const page = Number(params.get('page'));
    const type = String(params.get('type') || '').toUpperCase();
    const status = String(params.get('status') || '');
    const category = String(params.get('category') || '');
    return {
        page: Number.isInteger(page) && page > 0 ? page : 1,
        q: String(params.get('q') || '').slice(0, 100),
        type: TYPES.has(type) ? type : '',
        status: STATUSES.has(status) ? status : '',
        category: /^\d{1,12}$/.test(category) ? category : '',
    };
}

function toSearch(query) {
    const p = new URLSearchParams();
    if (query.q) p.set('q', query.q);
    if (query.type) p.set('type', query.type);
    if (query.status) p.set('status', query.status);
    if (query.category) p.set('category', query.category);
    if (query.page > 1) p.set('page', String(query.page));
    const text = p.toString();
    return text ? `?${text}` : '';
}

const tagsOf = (item) => (Array.isArray(item?.tags) ? item.tags.filter((t) => typeof t === 'string' && t) : []);

function TitleCell({ item }) {
    const tags = tagsOf(item);
    return (
        <span className="flex min-w-0 items-center gap-3">
            <MediaThumb item={item} />
            <span className="flex min-w-0 flex-col gap-1">
                <span className="font-medium text-ink [overflow-wrap:anywhere]">{item.title}</span>
                {tags.length ? (
                    <span className="flex flex-wrap gap-1">
                        {tags.slice(0, 2).map((tag) => (
                            <span key={tag} className="max-w-[140px] truncate rounded-[6px] border border-line px-1.5 text-caption text-ink-2">
                                {tag}
                            </span>
                        ))}
                        {tags.length > 2 ? <span className="rounded-[6px] border border-line px-1.5 text-caption text-ink-2">+{tags.length - 2}</span> : null}
                    </span>
                ) : null}
            </span>
        </span>
    );
}

/**
 * Media library list (Figma MB1 156:5533, states 268:7614, delete 263:5695).
 * Paging, search, type and status run on the server (/api/admin/media/items,
 * 20 a page). "ใช้ในคอร์ส" is read from the media courses the user can see;
 * the server still answers 409 MEDIA_IN_USE if an item is in use elsewhere.
 */
export default function MediaListView({ user }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const [query, setQuery] = useState(() => parseMediaQuery(params));
    const [searchText, setSearchText] = useState(query.q);
    const [state, setState] = useState({ status: 'loading', rows: [], total: 0, error: null });
    const [usage, setUsage] = useState(null); // { usage: Map, complete }
    const [categories, setCategories] = useState([]);
    const [toggling, setToggling] = useState(() => new Set());
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'blocked', row, courses? }
    const seq = useRef(0);

    const apply = useCallback((id, res) => {
        if (id !== seq.current) return;
        if (!res.ok || !Array.isArray(res.data?.items)) {
            setState({ status: 'error', rows: [], total: 0, error: res.error?.message || null });
            return;
        }
        setState({ status: 'ready', rows: res.data.items, total: Number(res.data.total) || 0, error: null });
    }, []);

    const fetchList = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return listMediaItems({ page: query.page, q: query.q, type: query.type, active: query.status, categoryId: query.category }).then((res) => apply(id, res));
    }, [query, apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    }, [fetchList]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    const refreshUsage = useCallback(() => loadUsage().then(setUsage), []);
    useEffect(() => {
        refreshUsage();
    }, [refreshUsage]);

    useEffect(() => {
        if (!isAdmin) return undefined;
        let cancelled = false;
        listMediaCategories().then((res) => {
            if (!cancelled && res.ok && Array.isArray(res.data)) setCategories(res.data);
        });
        return () => {
            cancelled = true;
        };
    }, [isAdmin]);

    const updateQuery = useCallback((patch) => {
        setQuery((prev) => {
            const next = { ...prev, ...patch };
            if (!('page' in patch)) next.page = 1;
            return next;
        });
    }, []);

    useEffect(() => {
        const next = `${MEDIA_ROUTES.library}${toSearch(query)}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => updateQuery({ q: searchText.trim().slice(0, 100) }), 300);
        return () => clearTimeout(timer);
    }, [searchText, query.q, updateQuery]);

    const usedBy = (row) => (usage ? usage.usage.get(String(row.id)) || [] : null);

    const toggle = async (row, on) => {
        if (toggling.has(row.id)) return;
        setToggling((prev) => new Set(prev).add(row.id));
        setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, active: on } : r)) }));
        const res = await toggleMediaItem(row.id, on);
        setToggling((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
        });
        if (!res.ok) {
            setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, active: !on } : r)) }));
            toast.error(mediaErrorText(res));
            return;
        }
        toast.success(on ? m.mediaToggledOn : m.mediaToggledOff);
    };

    const confirmDelete = async (current) => {
        const row = current?.row;
        if (!row) return;
        const res = await deleteMediaItem(row.id);
        if (!res.ok) {
            if (res.error?.code === 'MEDIA_IN_USE') {
                const courses = Array.isArray(res.data?.error?.courses) ? res.data.error.courses : [];
                setDialog({ kind: 'blocked', row, courses });
                return;
            }
            setDialog(null);
            toast.error(mediaErrorText(res));
            return;
        }
        setDialog(null);
        toast.success(m.mediaDeleted);
        if (state.rows.length === 1 && query.page > 1) updateQuery({ page: query.page - 1 });
        else load();
        refreshUsage();
    };

    const columns = [
        { key: 'title', header: m.colMedia, role: 'primary', width: '34%', cell: (row) => <TitleCell item={row} /> },
        { key: 'type', header: m.colType, width: '11%', cell: (row) => <TypeTag type={row.type} /> },
        { key: 'window', header: m.colWindow, width: '16%', cell: (row) => <span className="text-ink-2">{windowText(row.availableFrom, row.availableUntil, shortThaiDate)}</span> },
        { key: 'transcript', header: m.colTranscript, width: '13%', cell: (row) => <TranscriptPill status={row.transcript?.status} /> },
        {
            key: 'used',
            header: m.colUsedIn,
            width: '11%',
            cell: (row) => {
                const used = usedBy(row);
                return <span className="tabular-nums text-ink-2">{used === null ? '—' : used.length ? m.nCourses(used.length) : '–'}</span>;
            },
        },
        {
            key: 'active',
            header: m.colActive,
            role: 'status',
            width: '10%',
            cell: (row) => <Switch aria-label={m.toggleLabel(row.title)} checked={Boolean(row.active)} disabled={toggling.has(row.id)} onCheckedChange={(on) => toggle(row, on)} />,
        },
    ];

    const rowMenu = (row) => {
        const used = usedBy(row);
        const inUse = Boolean(used?.length);
        return [
            { label: m.edit, icon: Pencil, onSelect: () => router.push(MEDIA_ROUTES.libraryEdit(row.id)) },
            ...(row.transcript?.id ? [{ label: m.menuTranscript, icon: Captions, onSelect: () => router.push(MEDIA_ROUTES.transcriptEdit(row.transcript.id)) }] : []),
            { type: 'separator' },
            {
                label: m.delete,
                icon: Trash2,
                tone: 'danger',
                disabled: inUse,
                reason: inUse ? m.deleteUsedReason(used.length) : undefined,
                onSelect: () => setDialog({ kind: 'delete', row }),
            },
        ];
    };

    const typeOptions = [
        { value: '', label: m.filterAll },
        { value: 'YOUTUBE', label: m.youtube },
        { value: 'MP4', label: m.mp4 },
    ];
    const statusOptions = [
        { value: '', label: m.filterAll },
        { value: 'active', label: m.active },
        { value: 'inactive', label: m.inactive },
    ];
    const categoryOptions = [{ value: '', label: m.filterAll }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))];
    const filtering = Boolean(query.q || query.type || query.status || query.category);
    const current = dialog?.row;
    const addLink = (size) => (
        <Button size={size} leadingIcon={Plus} onClick={() => router.push(MEDIA_ROUTES.libraryNew)}>
            {m.mediaAdd}
        </Button>
    );

    return (
        <AdminShell user={user} title={m.mediaTitle} activeHref={MEDIA_ROUTES.library} actions={addLink()}>
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input type="search" leadingIcon={Search} aria-label={m.mediaSearch} placeholder={m.mediaSearch} value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
                            <div className="min-w-0 sm:min-w-[140px]">
                                <Select aria-label={m.colType} prefix={m.filterType} options={typeOptions} value={query.type} onChange={(value) => updateQuery({ type: value })} />
                            </div>
                            <div className="min-w-0 sm:min-w-[140px]">
                                <Select aria-label={m.status} prefix={m.filterStatus} options={statusOptions} value={query.status} onChange={(value) => updateQuery({ status: value })} />
                            </div>
                            {isAdmin && (categories.length || query.category) ? (
                                <div className="col-span-2 min-w-0 sm:col-span-1 sm:min-w-[160px]">
                                    <Select aria-label={m.category} prefix={m.filterCategory} options={categoryOptions} value={query.category} onChange={(value) => updateQuery({ category: value })} />
                                </div>
                            ) : null}
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="sm:ml-auto"
                            disabled={!filtering}
                            onClick={() => {
                                setSearchText('');
                                updateQuery({ q: '', type: '', status: '', category: '' });
                            }}
                        >
                            {m.clearFilters}
                        </Button>
                    </>
                }
                label={m.mediaTable}
                columns={columns}
                rows={state.rows}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={m.mediaError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={m.mediaEmpty}
                emptyAction={addLink('sm')}
                noResultsTitle={m.mediaNoResults(query.q)}
                noResultsAction={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            setSearchText('');
                            updateQuery({ q: '', type: '', status: '', category: '' });
                        }}
                    >
                        {m.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={5}
                footer={state.status === 'ready' && state.total > 0 ? <Pagination page={query.page} pageSize={PAGE_SIZE} total={state.total} unit={m.unit} onPageChange={(next) => updateQuery({ page: next })} /> : null}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                icon={Trash2}
                title={m.mediaDeleteTitle}
                details={
                    current
                        ? [
                              { label: m.mediaDetail, value: current.title },
                              { label: m.mediaDetailType, value: current.type === 'YOUTUBE' ? m.youtube : m.mp4 },
                              { label: m.mediaDetailUsed, value: usedBy(current) === null ? m.mediaUsedUnknown : m.none },
                          ]
                        : []
                }
                warning={m.mediaDeleteWarn}
                warningTone="danger"
                confirmLabel={m.mediaDeleteConfirm}
                cancelLabel={m.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => confirmDelete(dialog)}
            />

            <Modal
                open={dialog?.kind === 'blocked'}
                onClose={() => setDialog(null)}
                title={m.mediaBlockedTitle}
                tone="danger"
                size="sm"
                icon={Trash2}
                footer={
                    <Button variant="secondary" onClick={() => setDialog(null)}>
                        {m.close}
                    </Button>
                }
            >
                {current ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{m.mediaDetail}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{current.title}</dd>
                            <dt className="text-ink-3">{m.mediaDetailUsed}</dt>
                            <dd className="m-0 min-w-0">
                                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                    {(dialog?.courses || []).map((course) => (
                                        <li key={course.id}>
                                            <Link href={MEDIA_ROUTES.courseEdit(course.id)} className="font-medium text-brand-strong underline-offset-2 ui-hover:underline [overflow-wrap:anywhere]">
                                                {course.title}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </dd>
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                            <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                            <p className="m-0 min-w-0">{m.mediaBlockedNote}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>
        </AdminShell>
    );
}
