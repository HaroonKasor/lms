'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, Pencil, Plus, Search, Trash2, TriangleAlert } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Field, Input, Modal, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { MEDIA_ROUTES, createMediaCategory, deleteMediaCategory, listMediaCategories, listMediaCourses, listMediaItems, reorderMediaCategories, updateMediaCategory } from '../api';
import { mediaErrorText, move } from '../model';
import { m } from '../strings';

const NAME_MAX = 60;

/** Media count per category: one small request each (total only), capped. */
async function countMedia(categories) {
    const counts = new Map();
    for (const cat of categories.slice(0, 60)) {
        const res = await listMediaItems({ categoryId: cat.id });
        counts.set(String(cat.id), res.ok ? Number(res.data?.total) || 0 : null);
    }
    return counts;
}

function CategoryDialog({ row, rows, onClose, onSaved }) {
    const toast = useToast();
    const [name, setName] = useState(row?.name || '');
    // "ลำดับการแสดง" is the 1-based position in the list; stored sortOrder values may have gaps.
    const currentPosition = row ? rows.findIndex((r) => r.id === row.id) + 1 : rows.length + 1;
    const [order, setOrder] = useState(String(currentPosition));
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const nameRef = useRef(null);

    const submit = async (event) => {
        event.preventDefault();
        if (saving) return;
        const trimmed = name.trim();
        const errs = {};
        if (!trimmed || trimmed.length > NAME_MAX) errs.name = m.catNameRequired;
        const orderNum = Number(order);
        const maxPosition = row ? rows.length : rows.length + 1;
        if (!/^\d{1,4}$/.test(order) || orderNum < 1 || orderNum > maxPosition) errs.order = m.catOrderInvalid(maxPosition);
        if (Object.keys(errs).length) {
            setErrors(errs);
            if (errs.name) nameRef.current?.focus();
            return;
        }
        setSaving(true);
        const maxStored = rows.reduce((max, r) => Math.max(max, Number(r.sortOrder) || 0), 0);
        const body = { name: trimmed, sortOrder: row ? Number(row.sortOrder) || 0 : maxStored + 1 };
        const res = row ? await updateMediaCategory(row.id, body) : await createMediaCategory(body);
        if (res.ok && orderNum !== currentPosition) {
            // Move it to the chosen position through /reorder (the same call the arrows use).
            const others = rows.filter((r) => r.id !== row?.id).map((r) => Number(r.id));
            others.splice(orderNum - 1, 0, Number(res.data?.id ?? row.id));
            const moved = await reorderMediaCategories(others);
            if (!moved.ok) toast.error(mediaErrorText(moved));
        }
        setSaving(false);
        if (!res.ok) {
            if (res.error?.code === 'CONFLICT') {
                setErrors({ name: m.catDuplicate });
                nameRef.current?.focus();
            } else if (res.error?.code === 'INVALID_NAME') {
                setErrors({ name: m.catNameRequired });
                nameRef.current?.focus();
            } else toast.error(mediaErrorText(res));
            return;
        }
        toast.success(row ? m.catSaved : m.catCreated);
        onSaved();
    };

    const formId = 'media-category-form';
    return (
        <Modal
            open
            onClose={() => !saving && onClose()}
            title={row ? m.catEdit : m.catAdd}
            size="sm"
            initialFocusRef={nameRef}
            dismissible={!saving}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={saving}>
                        {m.cancel}
                    </Button>
                    <Button type="submit" form={formId} loading={saving}>
                        {row ? m.save : m.catAdd}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
                <Field label={m.catName} required error={errors.name}>
                    <Input
                        ref={nameRef}
                        value={name}
                        maxLength={NAME_MAX}
                        autoComplete="off"
                        onChange={(event) => {
                            setName(event.target.value);
                            setErrors((prev) => ({ ...prev, name: undefined }));
                        }}
                    />
                </Field>
                <Field label={m.catOrderField} error={errors.order}>
                    <Input
                        inputMode="numeric"
                        maxLength={4}
                        value={order}
                        onChange={(event) => {
                            setOrder(event.target.value.replace(/\D/g, ''));
                            setErrors((prev) => ({ ...prev, order: undefined }));
                        }}
                        className="tabular-nums"
                    />
                </Field>
            </form>
        </Modal>
    );
}

function OrderCell({ position, name, canUp, canDown, disabled, onMove }) {
    const btn = cx('inline-flex size-8 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);
    return (
        <span className="inline-flex items-center gap-1">
            <span className="min-w-6 tabular-nums text-ink">{position}</span>
            <button type="button" className={btn} aria-label={m.catUp(name)} disabled={disabled || !canUp} onClick={() => onMove(-1)}>
                <ChevronUp aria-hidden="true" size={18} />
            </button>
            <button type="button" className={btn} aria-label={m.catDown(name)} disabled={disabled || !canDown} onClick={() => onMove(1)}>
                <ChevronDown aria-hidden="true" size={18} />
            </button>
        </span>
    );
}

/**
 * /admin-dashboard/media/categories (Figma MA1 – MA4, 395:37435). Admin only:
 * the page redirects others and every /api/admin/media/categories call
 * requires an admin session. Order is changed with the arrows and saved
 * through /reorder; the add / edit form is short, so it is a modal.
 */
export default function MediaCategoriesAdmin({ user }) {
    const router = useRouter();
    const toast = useToast();
    const [state, setState] = useState({ status: 'loading', rows: [], media: null, courses: null, error: null });
    const [searchText, setSearchText] = useState('');
    const [q, setQ] = useState('');
    const [dialog, setDialog] = useState(null); // { kind: 'form' | 'delete' | 'blocked', row }
    const [reordering, setReordering] = useState(false);
    const seq = useRef(0);

    const apply = useCallback((id, cats, courses, media) => {
        if (id !== seq.current) return;
        if (!cats.ok || !Array.isArray(cats.data)) {
            setState({ status: 'error', rows: [], media: null, courses: null, error: cats.error?.message || null });
            return;
        }
        let courseCounts = null;
        if (courses?.ok && Array.isArray(courses.data)) {
            courseCounts = new Map();
            for (const c of courses.data) if (c.categoryId != null) courseCounts.set(String(c.categoryId), (courseCounts.get(String(c.categoryId)) || 0) + 1);
        }
        setState({ status: 'ready', rows: cats.data, media, courses: courseCounts, error: null });
    }, []);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return Promise.all([listMediaCategories(), listMediaCourses()]).then(async ([cats, courses]) => {
            const media = cats.ok && Array.isArray(cats.data) ? await countMedia(cats.data) : null;
            apply(id, cats, courses, media);
        });
    }, [apply]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        const timer = setTimeout(() => setQ(searchText.trim().slice(0, 100)), 250);
        return () => clearTimeout(timer);
    }, [searchText]);

    const filtered = useMemo(() => {
        const needle = q.toLocaleLowerCase('th');
        return needle ? state.rows.filter((row) => row.name.toLocaleLowerCase('th').includes(needle)) : state.rows;
    }, [state.rows, q]);

    const mediaOf = (row) => (state.media ? (state.media.get(String(row.id)) ?? null) : null);
    const coursesOf = (row) => (state.courses ? state.courses.get(String(row.id)) || 0 : null);

    const moveRow = async (row, delta) => {
        if (reordering) return;
        const index = state.rows.findIndex((r) => r.id === row.id);
        const next = move(state.rows, index, delta);
        if (next === state.rows) return;
        const previous = state.rows;
        setReordering(true);
        setState((prev) => ({ ...prev, rows: next.map((r, i) => ({ ...r, sortOrder: i })) }));
        const res = await reorderMediaCategories(next.map((r) => Number(r.id)));
        setReordering(false);
        if (!res.ok) {
            setState((prev) => ({ ...prev, rows: previous }));
            toast.error(mediaErrorText(res));
            return;
        }
        toast.success(m.catReordered);
    };

    const askDelete = (row) => {
        const media = mediaOf(row);
        setDialog({ kind: media ? 'blocked' : 'delete', row, media, courses: coursesOf(row) });
    };

    const confirmDelete = async (current) => {
        const row = current?.row;
        if (!row) return;
        const res = await deleteMediaCategory(row.id);
        if (!res.ok) {
            if (res.error?.code === 'CATEGORY_NOT_EMPTY') {
                setDialog({ ...current, kind: 'blocked' });
                return;
            }
            setDialog(null);
            toast.error(mediaErrorText(res));
            return;
        }
        setDialog(null);
        toast.success(m.catDeleted);
        load();
    };

    const searching = Boolean(q);
    const columns = [
        { key: 'name', header: m.catColName, role: 'primary', width: '40%', cell: (row) => <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.name}</span> },
        {
            key: 'media',
            header: m.catColMedia,
            width: '17%',
            cell: (row) => {
                const n = mediaOf(row);
                return <span className="tabular-nums text-ink">{n === null ? '—' : n.toLocaleString('th-TH')}</span>;
            },
        },
        {
            key: 'courses',
            header: m.catColCourses,
            width: '17%',
            cell: (row) => {
                const n = coursesOf(row);
                return <span className="tabular-nums text-ink">{n === null ? '—' : n.toLocaleString('th-TH')}</span>;
            },
        },
        {
            key: 'order',
            header: m.catColOrder,
            width: '20%',
            cell: (row) => {
                const index = state.rows.findIndex((r) => r.id === row.id);
                return <OrderCell position={index + 1} name={row.name} canUp={index > 0} canDown={index < state.rows.length - 1} disabled={reordering || searching} onMove={(delta) => moveRow(row, delta)} />;
            },
        },
    ];

    const rowMenu = (row) => [{ label: m.edit, icon: Pencil, onSelect: () => setDialog({ kind: 'form', row }) }, { type: 'separator' }, { label: m.delete, icon: Trash2, tone: 'danger', onSelect: () => askDelete(row) }];

    const current = dialog?.row;
    const addButton = (size) => (
        <Button size={size} leadingIcon={Plus} onClick={() => setDialog({ kind: 'form', row: null })}>
            {m.catAdd}
        </Button>
    );

    return (
        <AdminShell user={user} title={m.catTitle} activeHref={MEDIA_ROUTES.categories} actions={addButton()}>
            <DataTable
                toolbar={
                    <>
                        <div className="w-full sm:w-[354px] sm:shrink-0">
                            <Input type="search" leadingIcon={Search} aria-label={m.catSearch} placeholder={m.catSearch} value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                        </div>
                        <p className="m-0 text-body-sm text-ink-2 tabular-nums sm:ml-auto" aria-live="polite">
                            {state.status === 'ready' ? m.catCount(filtered.length) : ' '}
                        </p>
                    </>
                }
                label={m.catTable}
                columns={columns}
                rows={filtered}
                rowLabel={(row) => row.name}
                status={state.status}
                errorTitle={m.catError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={searching}
                emptyTitle={m.catEmpty}
                emptyAction={addButton('sm')}
                noResultsTitle={m.catNoResults(q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={() => setSearchText('')}>
                        {m.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={4}
            />

            {dialog?.kind === 'form' ? (
                <CategoryDialog
                    row={dialog.row}
                    rows={state.rows}
                    onClose={() => setDialog(null)}
                    onSaved={() => {
                        setDialog(null);
                        load();
                    }}
                />
            ) : null}

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                icon={Trash2}
                title={m.catDeleteTitle}
                details={
                    current
                        ? [
                              { label: m.catDetailName, value: current.name },
                              { label: m.catDetailMedia, value: dialog?.media === null ? '—' : m.nMedia(dialog?.media || 0) },
                              { label: m.catDetailCourses, value: dialog?.courses === null ? '—' : m.nCourses(dialog?.courses || 0) },
                          ]
                        : []
                }
                warning={dialog?.courses ? m.catDeleteWarnCourses(dialog.courses) : m.catDeleteWarn}
                warningTone="danger"
                confirmLabel={m.catDeleteConfirm}
                cancelLabel={m.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => confirmDelete(dialog)}
            />

            <Modal
                open={dialog?.kind === 'blocked'}
                onClose={() => setDialog(null)}
                title={m.catBlockedTitle}
                tone="danger"
                size="sm"
                icon={Trash2}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setDialog(null)}>
                            {m.close}
                        </Button>
                        {current ? <Button onClick={() => router.push(`${MEDIA_ROUTES.library}?category=${encodeURIComponent(current.id)}`)}>{m.catViewMedia}</Button> : null}
                    </>
                }
            >
                {current ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{m.catDetailName}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{current.name}</dd>
                            <dt className="text-ink-3">{m.catDetailMedia}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{dialog?.media ? m.nMedia(dialog.media) : '—'}</dd>
                            <dt className="text-ink-3">{m.catDetailCourses}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{dialog?.courses === null ? '—' : m.nCourses(dialog?.courses || 0)}</dd>
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                            <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                            <p className="m-0 min-w-0">{m.catBlockedNote}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>
        </AdminShell>
    );
}
