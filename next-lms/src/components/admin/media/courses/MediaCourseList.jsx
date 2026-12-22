'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ExternalLink, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Pagination, Select, StatusPill, Switch, useToast } from '@/components/ui';
import { MEDIA_ROUTES, deleteMediaCourse, listAuthoredCourses, listMediaCourses, updateMediaCourse } from '../api';
import { MediaThumb } from '../common';
import { bindingStatus, courseBodyFromRow, mediaErrorText } from '../model';
import { m } from '../strings';

const PAGE_SIZE = 20;
const STATUS_TONE = { published: 'success', draft: 'neutral', unbound: 'warning' };

/** media course id → the authored course bound to it (Course.mediaCourseId is unique). */
export function boundMap(courses) {
    const map = new Map();
    for (const course of Array.isArray(courses) ? courses : []) {
        if (course?.mediaCourseId != null && course.authoringType === 'MEDIA') map.set(String(course.mediaCourseId), course);
    }
    return map;
}

export function filterMediaCourses(rows, bound, { q, category, status }) {
    const needle = q.trim().toLocaleLowerCase('th');
    return rows.filter((row) => {
        if (
            needle &&
            !String(row.title || '')
                .toLocaleLowerCase('th')
                .includes(needle)
        )
            return false;
        if (category && String(row.categoryId ?? '') !== category) return false;
        if (status && bindingStatus(bound.get(String(row.id))) !== status) return false;
        return true;
    });
}

const coverItem = (row) => (row.coverPath ? { thumbnailPath: row.coverPath } : null);

/**
 * Media course list (Figma MD1 267:6919, delete MD5 267:8503). The API
 * returns every course the user may manage in one array, so search, filters
 * and paging run here. "สถานะ" is the bound course's publish state; a media
 * course is played through the course that uses it.
 */
export default function MediaCourseList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const [state, setState] = useState({ status: 'loading', rows: [], bound: new Map(), error: null });
    const [searchText, setSearchText] = useState(() => String(params.get('q') || '').slice(0, 100));
    const [query, setQuery] = useState(() => ({
        q: String(params.get('q') || '').slice(0, 100),
        category: /^\d{1,12}$/.test(String(params.get('category') || '')) ? String(params.get('category')) : '',
        status: ['published', 'draft', 'unbound'].includes(String(params.get('status'))) ? String(params.get('status')) : '',
        page: 1,
    }));
    const [toggling, setToggling] = useState(() => new Set());
    const [dialog, setDialog] = useState(null); // { row }
    const seq = useRef(0);

    const apply = useCallback((id, list, courses) => {
        if (id !== seq.current) return;
        if (!list.ok || !Array.isArray(list.data)) {
            setState({ status: 'error', rows: [], bound: new Map(), error: list.error?.message || null });
            return;
        }
        setState({ status: 'ready', rows: list.data, bound: boundMap(courses.ok ? courses.data?.courses : []), error: null });
    }, []);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return Promise.all([listMediaCourses(), listAuthoredCourses()]).then(([list, courses]) => apply(id, list, courses));
    }, [apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => setQuery((prev) => ({ ...prev, q: searchText.trim().slice(0, 100), page: 1 })), 250);
        return () => clearTimeout(timer);
    }, [searchText, query.q]);

    useEffect(() => {
        const p = new URLSearchParams();
        if (query.q) p.set('q', query.q);
        if (query.category) p.set('category', query.category);
        if (query.status) p.set('status', query.status);
        const next = `${MEDIA_ROUTES.courses}${p.toString() ? `?${p}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    const filtered = useMemo(() => filterMediaCourses(state.rows, state.bound, query), [state.rows, state.bound, query]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const categories = useMemo(() => {
        const map = new Map();
        for (const row of state.rows) if (row.category) map.set(String(row.category.id), row.category.name);
        return Array.from(map, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'th'));
    }, [state.rows]);
    const boundOf = (row) => state.bound.get(String(row.id)) || null;

    const togglePublic = async (row, on) => {
        if (toggling.has(row.id)) return;
        setToggling((prev) => new Set(prev).add(row.id));
        setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, isPublic: on } : r)) }));
        const res = await updateMediaCourse(row.id, courseBodyFromRow(row, { isPublic: on }));
        setToggling((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
        });
        if (!res.ok) {
            setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, isPublic: !on } : r)) }));
            toast.error(mediaErrorText(res));
            return;
        }
        toast.success(on ? m.mcPublicOn : m.mcPublicOff);
    };

    const preview = (course) => {
        window.open(MEDIA_ROUTES.learnerPlay(course.id), '_blank', 'noopener,noreferrer');
    };

    const confirmDelete = async (current) => {
        const row = current?.row;
        if (!row) return;
        const res = await deleteMediaCourse(row.id);
        setDialog(null);
        if (!res.ok) {
            toast.error(mediaErrorText(res));
            return;
        }
        toast.success(m.mcDeleted);
        load();
    };

    const columns = [
        {
            key: 'title',
            header: m.mcColName,
            role: 'primary',
            width: '38%',
            cell: (row) => (
                <span className="flex min-w-0 items-center gap-3">
                    <MediaThumb item={coverItem(row)} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.title}</span>
                        {row.category?.name ? <span className="text-caption text-ink-3">{row.category.name}</span> : null}
                    </span>
                </span>
            ),
        },
        { key: 'clips', header: m.mcColClips, width: '9%', cell: (row) => <span className="tabular-nums text-ink">{(Number(row._count?.items) || 0).toLocaleString('th-TH')}</span> },
        {
            key: 'bound',
            header: m.mcColBound,
            width: '22%',
            cell: (row) => {
                const course = boundOf(row);
                return course ? (
                    <Link href={MEDIA_ROUTES.courseAdminEdit(course.id)} className="text-ink underline-offset-2 ui-hover:text-brand-strong ui-hover:underline [overflow-wrap:anywhere]">
                        {course.title}
                    </Link>
                ) : (
                    <span className="text-ink-3">{m.mcNotBound}</span>
                );
            },
        },
        {
            key: 'public',
            header: m.mcColPublic,
            width: '11%',
            cell: (row) => <Switch aria-label={`${m.mcPublic} ${row.title}`} checked={Boolean(row.isPublic)} disabled={toggling.has(row.id)} onCheckedChange={(on) => togglePublic(row, on)} />,
        },
        {
            key: 'status',
            header: m.status,
            role: 'status',
            width: '13%',
            cell: (row) => {
                const status = bindingStatus(boundOf(row));
                return <StatusPill tone={STATUS_TONE[status]}>{m.mcStatus[status]}</StatusPill>;
            },
        },
    ];

    const rowMenu = (row) => {
        const course = boundOf(row);
        return [
            { label: m.edit, icon: Pencil, onSelect: () => router.push(MEDIA_ROUTES.courseEdit(row.id)) },
            { label: m.mcPreview, icon: Eye, disabled: !course, reason: course ? undefined : m.mcPreviewNeedsCourse, onSelect: () => course && preview(course) },
            ...(course ? [{ label: m.mcOpenCourse, icon: ExternalLink, onSelect: () => router.push(MEDIA_ROUTES.courseAdminEdit(course.id)) }] : []),
            { type: 'separator' },
            { label: m.delete, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ row }) },
        ];
    };

    const statusOptions = [{ value: '', label: m.filterAll }, ...['published', 'draft', 'unbound'].map((s) => ({ value: s, label: m.mcStatus[s] }))];
    const categoryOptions = [{ value: '', label: m.filterAll }, ...categories];
    const filtering = Boolean(query.q || query.category || query.status);
    const current = dialog?.row;
    const currentBound = current ? boundOf(current) : null;
    const addButton = (size) => (
        <Button size={size} leadingIcon={Plus} onClick={() => router.push(MEDIA_ROUTES.courseNew)}>
            {m.mcAdd}
        </Button>
    );

    return (
        <AdminShell user={user} title={m.mcTitle} activeHref={MEDIA_ROUTES.courses} actions={addButton()}>
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input type="search" leadingIcon={Search} aria-label={m.mcSearch} placeholder={m.mcSearch} value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:flex">
                            <div className="min-w-0 sm:min-w-[150px]">
                                <Select
                                    aria-label={m.category}
                                    prefix={m.filterCategory}
                                    options={categoryOptions}
                                    value={query.category}
                                    onChange={(value) => setQuery((prev) => ({ ...prev, category: value, page: 1 }))}
                                />
                            </div>
                            <div className="min-w-0 sm:min-w-[140px]">
                                <Select aria-label={m.status} prefix={m.filterStatus} options={statusOptions} value={query.status} onChange={(value) => setQuery((prev) => ({ ...prev, status: value, page: 1 }))} />
                            </div>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="sm:ml-auto"
                            disabled={!filtering}
                            onClick={() => {
                                setSearchText('');
                                setQuery({ q: '', category: '', status: '', page: 1 });
                            }}
                        >
                            {m.clearFilters}
                        </Button>
                    </>
                }
                label={m.mcTable}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={m.mcError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={m.mcEmpty}
                emptyAction={addButton('sm')}
                noResultsTitle={m.mcNoResults(query.q)}
                noResultsAction={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            setSearchText('');
                            setQuery({ q: '', category: '', status: '', page: 1 });
                        }}
                    >
                        {m.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={4}
                footer={
                    state.status === 'ready' && filtered.length > 0 ? (
                        <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} unit={m.mcUnit} onPageChange={(next) => setQuery((prev) => ({ ...prev, page: next }))} />
                    ) : null
                }
            />

            <ConfirmDialog
                open={Boolean(current)}
                tone="danger"
                icon={Trash2}
                title={m.mcDeleteTitle}
                details={
                    current
                        ? [
                              { label: m.mcDetailName, value: current.title },
                              { label: m.mcDetailClips, value: m.nClips(Number(current._count?.items) || 0) },
                              { label: m.mcDetailBound, value: currentBound ? currentBound.title : m.mcNotBound },
                          ]
                        : []
                }
                warning={currentBound ? m.mcDeleteBoundWarn(currentBound.title) : m.mcDeleteWarn}
                warningTone="danger"
                confirmLabel={m.mcDeleteConfirm}
                cancelLabel={m.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => confirmDelete(dialog)}
            />
        </AdminShell>
    );
}
