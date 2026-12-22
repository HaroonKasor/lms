'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronUp, CircleAlert, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Field, Input, Modal, Pagination, Select, Switch, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { listCategories, listCourses } from '../api';
import {
    NAME_MAX,
    PAGE_SIZE,
    byOrder,
    categoryErrorText,
    countCourses,
    createPayload,
    filterCategories,
    isDuplicateError,
    isInUseError,
    parseQuery,
    queryToSearch,
    supportsOrder,
    updatePayload,
    validateCategory,
} from './model';
import { k } from './strings';

const LIST_PATH = '/admin-dashboard/learn/category';
const coursesInCategory = (id) => `/admin-dashboard/learn/course?category=${encodeURIComponent(id)}`;

const saveCategory = (id, body) => (id ? apiFetch(`/api/categories?id=${encodeURIComponent(id)}`, { method: 'PUT', body }) : apiFetch('/api/categories', { method: 'POST', body }));
const removeCategory = (id) => apiFetch(`/api/categories?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
const reorderCategories = (ids) => apiFetch('/api/categories/reorder', { method: 'PUT', body: { ids } });

/** Add / edit dialog (Figma L-A2): a short form, so a modal is allowed (ui-design-rules §1). */
function CategoryDialog({ open, row, withOrder, onClose, onSaved }) {
    const toast = useToast();
    const [form, setForm] = useState(() => ({ name: row?.name || '', sortOrder: row?.sortOrder ?? '', isActive: row ? Boolean(row.isActive) : true }));
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const nameRef = useRef(null);

    const submit = async (event) => {
        event.preventDefault();
        if (saving) return;
        const errs = validateCategory(form, { withOrder });
        if (Object.keys(errs).length) {
            setErrors(errs);
            nameRef.current?.focus();
            return;
        }
        setSaving(true);
        const body = row ? updatePayload(row, { name: form.name, isActive: form.isActive, sortOrder: form.sortOrder }, { withOrder }) : createPayload(form, { withOrder });
        const res = await saveCategory(row?.id, body);
        setSaving(false);
        if (!res.ok) {
            if (isDuplicateError(res.error)) {
                setErrors({ name: 'duplicate' });
                nameRef.current?.focus();
            } else {
                toast.error(categoryErrorText(res, k.saveFailed));
            }
            return;
        }
        toast.success(row ? k.updated : k.created);
        onSaved();
    };

    const nameError = errors.name === 'required' ? k.nameRequired : errors.name === 'long' ? k.nameLong : errors.name === 'duplicate' ? k.duplicate : null;
    const formId = 'category-form';
    return (
        <Modal
            open={open}
            onClose={() => !saving && onClose()}
            title={row ? k.editTitle : k.addTitle}
            size="sm"
            initialFocusRef={nameRef}
            dismissible={!saving}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={saving}>
                        {k.cancel}
                    </Button>
                    <Button type="submit" form={formId} loading={saving}>
                        {k.save}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
                <Field label={k.name} required error={nameError}>
                    <Input
                        ref={nameRef}
                        value={form.name}
                        maxLength={NAME_MAX}
                        autoComplete="off"
                        onChange={(event) => {
                            setForm((prev) => ({ ...prev, name: event.target.value }));
                            setErrors((prev) => ({ ...prev, name: undefined }));
                        }}
                    />
                </Field>
                {withOrder ? (
                    <Field label={k.order} error={errors.sortOrder ? k.orderInvalid : null}>
                        <Input
                            inputMode="numeric"
                            maxLength={6}
                            value={String(form.sortOrder ?? '')}
                            onChange={(event) => setForm((prev) => ({ ...prev, sortOrder: event.target.value.replace(/\D/g, '') }))}
                            className="tabular-nums"
                        />
                    </Field>
                ) : null}
                <div className="flex items-center justify-between gap-4">
                    <label htmlFor="category-active" className="text-body text-ink">
                        {k.active}
                    </label>
                    <Switch id="category-active" checked={form.isActive} onCheckedChange={(on) => setForm((prev) => ({ ...prev, isActive: on }))} />
                </div>
            </form>
        </Modal>
    );
}

export default function CategoriesAdmin({ user }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const [query, setQuery] = useState(() => parseQuery(params));
    const [searchText, setSearchText] = useState(query.q);
    const [state, setState] = useState({ status: 'loading', rows: [], counts: null, error: null });
    const [dialog, setDialog] = useState(null); // { kind: 'form' | 'delete' | 'blocked', row }
    const [toggling, setToggling] = useState(() => new Set());
    const [reordering, setReordering] = useState(false);
    const seq = useRef(0);

    const apply = useCallback((id, [cats, courses]) => {
        if (id !== seq.current) return;
        if (!cats.ok || !Array.isArray(cats.data)) {
            setState({ status: 'error', rows: [], counts: null, error: cats.error?.message || k.loadErrorHint });
            return;
        }
        // Counts come from the full course list, which only an admin gets; an instructor sees "—".
        const counts = courses?.ok ? countCourses(courses.data?.courses) : null;
        setState({ status: 'ready', rows: cats.data, counts, error: null });
    }, []);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return Promise.all([listCategories(), isAdmin ? listCourses() : Promise.resolve(null)]).then((result) => apply(id, result));
    }, [isAdmin, apply]);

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

    // Mirror the query into the URL after render (a router update inside a state updater warns).
    useEffect(() => {
        const next = `${LIST_PATH}${queryToSearch(query)}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => updateQuery({ q: searchText.slice(0, 100) }), 250);
        return () => clearTimeout(timer);
    }, [searchText, query.q, updateQuery]);

    const withOrder = supportsOrder(state.rows);
    const filtered = useMemo(() => filterCategories(state.rows, query), [state.rows, query]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const countOf = (row) => (state.counts ? state.counts.get(String(row.id)) || 0 : null);

    const toggle = async (row, on) => {
        if (toggling.has(row.id)) return;
        setToggling((prev) => new Set(prev).add(row.id));
        setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, isActive: on } : r)) }));
        const res = await saveCategory(row.id, updatePayload(row, { isActive: on }, { withOrder }));
        setToggling((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
        });
        if (!res.ok) {
            setState((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...r, isActive: !on } : r)) }));
            toast.error(categoryErrorText(res, k.saveFailed));
            return;
        }
        toast.success(on ? k.turnedOn(row.name) : k.turnedOff(row.name));
    };

    // Arrows swap neighbours in the full display order and save it through PUT /api/categories/reorder.
    const ordered = useMemo(() => byOrder(state.rows), [state.rows]);
    const moveRow = async (row, delta) => {
        if (reordering) return;
        const index = ordered.findIndex((r) => r.id === row.id);
        const target = index + delta;
        if (index < 0 || target < 0 || target >= ordered.length) return;
        const next = [...ordered];
        [next[index], next[target]] = [next[target], next[index]];
        const previous = state.rows;
        setReordering(true);
        setState((prev) => ({ ...prev, rows: next.map((r, i) => ({ ...r, sortOrder: i + 1 })) }));
        const res = await reorderCategories(next.map((r) => Number(r.id)));
        setReordering(false);
        if (!res.ok) {
            setState((prev) => ({ ...prev, rows: previous }));
            toast.error(categoryErrorText(res, k.saveFailed));
            return;
        }
        toast.success(k.reordered);
    };

    const askDelete = (row) => {
        const count = countOf(row);
        setDialog({ kind: count ? 'blocked' : 'delete', row, count });
    };

    const confirmDelete = async (current) => {
        const row = current?.row;
        if (!row) return;
        const res = await removeCategory(row.id);
        if (!res.ok) {
            if (isInUseError(res.error)) {
                setDialog({ kind: 'blocked', row, count: countOf(row) });
                return;
            }
            setDialog(null);
            toast.error(categoryErrorText(res, k.deleteFailed));
            return;
        }
        setDialog(null);
        toast.success(k.deleted);
        load();
    };

    const filtering = Boolean(query.q || query.status);
    const columns = [
        { key: 'name', header: k.colName, role: 'primary', width: withOrder ? '43%' : '55%', cell: (row) => <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.name}</span> },
        {
            key: 'courses',
            header: k.colCourses,
            width: '18%',
            cell: (row) => {
                const count = countOf(row);
                return <span className="tabular-nums text-ink">{count === null ? '—' : k.courses(count)}</span>;
            },
        },
        ...(withOrder
            ? [
                  {
                      key: 'order',
                      header: k.colOrder,
                      width: '18%',
                      cell: (row) => {
                          const index = ordered.findIndex((r) => r.id === row.id);
                          const locked = reordering || filtering;
                          const btn = cx('inline-flex size-8 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);
                          return (
                              <span className="inline-flex items-center gap-1">
                                  <span className="min-w-6 tabular-nums text-ink">{index + 1}</span>
                                  <button type="button" className={btn} aria-label={k.moveUp(row.name)} disabled={locked || index <= 0} onClick={() => moveRow(row, -1)}>
                                      <ChevronUp aria-hidden="true" size={18} />
                                  </button>
                                  <button type="button" className={btn} aria-label={k.moveDown(row.name)} disabled={locked || index >= ordered.length - 1} onClick={() => moveRow(row, 1)}>
                                      <ChevronDown aria-hidden="true" size={18} />
                                  </button>
                              </span>
                          );
                      },
                  },
              ]
            : []),
        {
            key: 'active',
            header: k.colActive,
            role: 'status',
            width: withOrder ? '14%' : '20%',
            cell: (row) => <Switch aria-label={k.toggleLabel(row.name)} checked={Boolean(row.isActive)} disabled={toggling.has(row.id)} onCheckedChange={(on) => toggle(row, on)} />,
        },
    ];

    const rowMenu = (row) => [
        { label: k.menuEdit, icon: Pencil, onSelect: () => setDialog({ kind: 'form', row }) },
        { type: 'separator' },
        { label: k.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => askDelete(row) },
    ];

    const statusOptions = [
        { value: '', label: k.filterAll },
        { value: 'active', label: k.statusActive },
        { value: 'inactive', label: k.statusInactive },
    ];
    const current = dialog?.row;

    return (
        <AdminShell
            user={user}
            title={k.pageTitle}
            actions={
                <Button leadingIcon={Plus} onClick={() => setDialog({ kind: 'form', row: null })}>
                    {k.add}
                </Button>
            }
        >
            <DataTable
                toolbar={
                    <>
                        <div className="w-full sm:w-[354px] sm:shrink-0">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={k.searchLabel}
                                placeholder={k.searchPlaceholder}
                                value={searchText}
                                maxLength={100}
                                onChange={(event) => setSearchText(event.target.value)}
                            />
                        </div>
                        <div className="sm:w-auto sm:min-w-[136px] sm:shrink-0">
                            <Select aria-label={k.colActive} prefix={k.filterStatus} options={statusOptions} value={query.status} onChange={(value) => updateQuery({ status: value })} />
                        </div>
                    </>
                }
                label={k.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.name}
                status={state.status}
                errorTitle={k.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={k.emptyTitle}
                emptyAction={
                    <Button size="sm" leadingIcon={Plus} onClick={() => setDialog({ kind: 'form', row: null })}>
                        {k.add}
                    </Button>
                }
                noResultsTitle={k.noResults(query.q)}
                noResultsAction={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            setSearchText('');
                            updateQuery({ q: '', status: '' });
                        }}
                    >
                        {k.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={3}
                footer={state.status === 'ready' && filtered.length > 0 ? <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} unit={k.unit} onPageChange={(next) => updateQuery({ page: next })} /> : null}
            />

            {dialog?.kind === 'form' ? (
                <CategoryDialog
                    open
                    row={dialog.row}
                    withOrder={withOrder}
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
                title={k.deleteTitle}
                details={
                    current
                        ? [
                              { label: k.category, value: current.name },
                              { label: k.usedIn, value: dialog?.count === null ? '—' : k.none },
                          ]
                        : []
                }
                warning={k.deleteWarning}
                confirmLabel={k.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => confirmDelete(dialog)}
            />

            <Modal
                open={dialog?.kind === 'blocked'}
                onClose={() => setDialog(null)}
                title={k.blockedTitle}
                tone="danger"
                size="sm"
                icon={Trash2}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setDialog(null)}>
                            {k.cancel}
                        </Button>
                        {current ? <Button onClick={() => router.push(coursesInCategory(current.id))}>{k.viewCourses}</Button> : null}
                    </>
                }
            >
                {current ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{k.category}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{current.name}</dd>
                            <dt className="text-ink-3">{k.usedIn}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{dialog?.count ? k.courses(dialog.count) : k.inUse}</dd>
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                            <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                            <p className="m-0 min-w-0">{k.blockedNote(dialog?.count)}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>
        </AdminShell>
    );
}
