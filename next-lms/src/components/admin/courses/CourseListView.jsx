'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarDays, CircleAlert, ExternalLink, Eye, EyeOff, Flag, Globe, Pencil, Plus, Search, Send, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Modal, Pagination, Select, buttonClasses, useToast } from '@/components/ui';
import { CourseStatusPill, TypeBadge } from './badges';
import { ROUNDS_READY, ROUTES, deleteCourse, listCategories, listCourses, listCoursesPage, runSequential, updateCourse } from './api';
import {
    PAGE_SIZE,
    STATUSES,
    TYPES,
    canHide,
    canPublish,
    courseStatus,
    courseVisibility,
    filterCourses,
    isFiltered,
    pageOf,
    parseQuery,
    publishingPayload,
    queryToSearch,
    serverParams,
    registrationSummary,
    summariseCodes,
} from './rows';
import { c } from './strings';

function VisibilityText({ value }) {
    const Icon = value === 'public' ? Globe : EyeOff;
    return (
        <span className="inline-flex items-center gap-1.5 text-body text-ink-2">
            <Icon aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
            {c.visibility[value]}
        </span>
    );
}

function RegistrationText({ summary }) {
    if (summary.kind === 'open') return <span className="text-body text-ink tabular-nums">{c.regOpen(summary.count)}</span>;
    if (summary.kind === 'closed') {
        return (
            <span className="inline-flex items-center gap-1.5 text-body font-medium text-warn-ink">
                <Flag aria-hidden="true" size={15} className="shrink-0 text-warn-icon" />
                {c.regClosed}
            </span>
        );
    }
    return <span className="text-body text-ink-3">{c.regNone}</span>;
}

export default function CourseListView({ user, params }) {
    const router = useRouter();
    const toast = useToast();
    const [query, setQuery] = useState(() => parseQuery(params));
    const [searchText, setSearchText] = useState(query.q);
    const [state, setState] = useState({ status: 'loading', courses: [], total: 0, server: false, error: null });
    const [categories, setCategories] = useState([]);
    const [now, setNow] = useState(null);
    const [dialog, setDialog] = useState(null); // { kind, courses }
    const loadSeq = useRef(0);

    // Fetch, then apply in a .then callback: the first load needs no
    // synchronous setState (state already starts as "loading").
    const apply = useCallback((seq, server, [courses, cats]) => {
        if (seq !== loadSeq.current) return;
        if (cats?.ok && Array.isArray(cats.data)) setCategories(cats.data);
        setNow(new Date());
        if (courses.ok && Array.isArray(courses.data?.courses)) {
            setState({ status: 'ready', courses: courses.data.courses, total: Number(courses.data.total ?? courses.data.courses.length), server, error: null });
        } else {
            setState({ status: 'error', courses: [], total: 0, server, error: courses.error?.message || null });
        }
    }, []);

    // Paging and filters run on the server when it can answer the query (4b item 7).
    const serverQuery = serverParams(query);
    const paramsKey = serverQuery ? JSON.stringify(serverQuery) : 'all';
    const fetchAll = useCallback(() => {
        loadSeq.current += 1;
        const seq = loadSeq.current;
        const wanted = paramsKey === 'all' ? null : JSON.parse(paramsKey);
        return Promise.all([wanted ? listCoursesPage(wanted) : listCourses(), listCategories()]).then((result) => apply(seq, Boolean(wanted), result));
    }, [apply, paramsKey]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    // Keep the list query in the URL (shareable, survives Back) without a server round trip.
    const updateQuery = useCallback((patch) => {
        setQuery((prev) => {
            const next = { ...prev, ...patch };
            if (!('page' in patch)) next.page = 1;
            return next;
        });
    }, []);

    // Mirror the query into the URL after render (a router update inside a state updater warns).
    useEffect(() => {
        const next = `${ROUTES.list}${queryToSearch(query)}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    // Debounced search box → query.q
    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => updateQuery({ q: searchText.slice(0, 100) }), 250);
        return () => clearTimeout(timer);
    }, [searchText, query.q, updateQuery]);

    const categoryName = useMemo(() => new Map(categories.map((cat) => [String(cat.id), cat.name])), [categories]);
    const filtered = useMemo(() => (state.server ? state.courses : filterCourses(state.courses, query)), [state.courses, state.server, query]);
    const local = pageOf(filtered, query.page);
    const page = state.server ? query.page : local.page;
    const rows = state.server ? state.courses : local.rows;
    const total = state.server ? state.total : filtered.length;
    const byId = useMemo(() => new Map(state.courses.map((course) => [String(course.id), course])), [state.courses]);
    const filteredNow = isFiltered(query);

    const clearFilters = () => {
        setSearchText('');
        updateQuery({ q: '', status: '', type: '', category: '' });
    };

    const statusOptions = [{ value: '', label: c.filterAll }, ...STATUSES.map((value) => ({ value, label: c.status[value] }))];
    const typeOptions = [{ value: '', label: c.filterAll }, ...TYPES.map((value) => ({ value, label: c.type[value] }))];
    const categoryOptions = [{ value: '', label: c.filterAll }, ...categories.map((cat) => ({ value: String(cat.id), label: cat.name }))];

    const columns = [
        { key: 'code', header: c.colCode, width: '12%', sortable: true, cell: (row) => <span className="text-body text-ink-2 [overflow-wrap:anywhere]">{row.courseCode}</span> },
        {
            key: 'title',
            header: c.colName,
            role: 'primary',
            width: '28%',
            sortable: true,
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <Link href={ROUTES.edit(row.id)} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                        {row.title}
                    </Link>
                    <span className="truncate text-caption text-ink-3">{categoryName.get(String(row.categoryId)) || row.categories?.name || c.noCategory}</span>
                </div>
            ),
        },
        { key: 'type', header: c.colType, width: '11%', cell: (row) => <TypeBadge type={row.authoringType} /> },
        { key: 'status', header: c.colStatus, role: 'status', width: '12%', cell: (row) => <CourseStatusPill status={courseStatus(row)} /> },
        { key: 'visibility', header: c.colVisibility, width: '11%', cell: (row) => <VisibilityText value={courseVisibility(row)} /> },
        { key: 'registration', header: c.colRegistration, width: '13%', cell: (row) => <RegistrationText summary={registrationSummary(row, now || new Date())} /> },
        {
            key: 'learners',
            header: c.colLearners,
            width: '8%',
            cell: (row) => <span className="text-body text-ink tabular-nums">{row.learnerCount === undefined ? '—' : Number(row.learnerCount).toLocaleString('th-TH')}</span>,
        },
        {
            key: 'rounds',
            header: <span className="sr-only">{c.colRounds}</span>,
            width: '13%',
            cell: (row) =>
                ROUNDS_READY ? (
                    <Link href={ROUTES.rounds(row.id)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        <CalendarDays aria-hidden="true" size={16} />
                        {c.rounds}
                    </Link>
                ) : (
                    <Button variant="secondary" size="sm" leadingIcon={CalendarDays} disabled>
                        {c.rounds}
                    </Button>
                ),
        },
    ];

    const rowMenu = (row) => [
        { label: c.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
        { label: c.menuView, icon: ExternalLink, onSelect: () => window.open(ROUTES.learnerView(row.id), '_blank', 'noopener,noreferrer') },
        { type: 'separator' },
        { label: c.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ kind: 'delete', courses: [row] }) },
    ];

    const pick = (ids) => ids.map((id) => byId.get(String(id))).filter(Boolean);

    const bulkActions = [
        {
            key: 'publish',
            label: c.bulkPublish,
            icon: Send,
            disabled: (ids) => !pick(ids).some(canPublish),
            onClick: (ids, { clear }) => setDialog({ kind: 'publish', courses: pick(ids), clear }),
        },
        {
            key: 'hide',
            label: c.bulkHide,
            icon: EyeOff,
            disabled: (ids) => !pick(ids).some(canHide),
            onClick: (ids, { clear }) => setDialog({ kind: 'hide', courses: pick(ids), clear }),
        },
        {
            key: 'delete',
            label: c.bulkDelete,
            icon: Trash2,
            tone: 'danger',
            onClick: (ids, { clear }) => setDialog({ kind: 'bulk-delete', courses: pick(ids), clear }),
        },
    ];

    const closeDialog = () => setDialog(null);

    // The dialog state is passed in, never read from the closure: the React
    // Compiler reads closure dependencies eagerly, and `dialog` is null when closed.
    async function runPatch(kind, current) {
        const eligible = (current?.courses || []).filter(kind === 'publish' ? canPublish : canHide);
        const overrides = kind === 'publish' ? { status: 'active', visibility: 'public' } : { visibility: 'hidden' };
        const results = await runSequential(eligible, (course) => updateCourse(course.id, publishingPayload(course, overrides)));
        const done = results.filter((r) => r.result.ok).length;
        const failed = results.filter((r) => !r.result.ok);
        if (done) toast.success(kind === 'publish' ? c.published(done) : c.hidden(done));
        if (failed.length) toast.error(c.bulkFailed(failed.length, failed[0].result.error?.message || c.saveFailed));
        current?.clear?.();
        closeDialog();
        load();
    }

    async function runDelete(current, { single }) {
        const courses = current?.courses || [];
        const results = await runSequential(courses, (course) => deleteCourse(course.id));
        const done = results.filter((r) => r.result.ok).length;
        const blocked = results.filter((r) => r.result.error?.code === 'COURSE_HAS_ENROLMENTS');
        const failed = results.filter((r) => !r.result.ok && r.result.error?.code !== 'COURSE_HAS_ENROLMENTS');
        if (single && blocked.length) {
            setDialog({ kind: 'blocked', courses });
            return;
        }
        if (done) toast.success(single ? c.deleted : c.deletedMany(done));
        if (blocked.length) toast.error(c.bulkFailed(blocked.length, c.blockedTitle));
        if (failed.length) toast.error(c.bulkFailed(failed.length, failed[0].result.error?.message || c.saveFailed));
        current?.clear?.();
        closeDialog();
        load();
    }

    const dialogCourses = dialog?.courses || [];
    const one = dialogCourses[0];
    const publishable = dialogCourses.filter(canPublish);
    const hideable = dialogCourses.filter(canHide);

    return (
        <AdminShell
            user={user}
            title={c.pageTitle}
            actions={
                <Link href={ROUTES.create} className={buttonClasses({ variant: 'primary' })}>
                    <Plus aria-hidden="true" size={18} />
                    {c.create}
                </Link>
            }
        >
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={c.searchLabel}
                                placeholder={c.searchPlaceholder}
                                value={searchText}
                                maxLength={100}
                                onChange={(event) => setSearchText(event.target.value)}
                            />
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex lg:flex-1 lg:items-center">
                            <div className="lg:w-auto lg:min-w-[128px] lg:shrink-0">
                                <Select aria-label={c.colStatus} prefix={c.filterStatus} options={statusOptions} value={query.status} onChange={(value) => updateQuery({ status: value })} />
                            </div>
                            <div className="lg:w-auto lg:min-w-[128px] lg:shrink-0">
                                <Select aria-label={c.colType} prefix={c.filterType} options={typeOptions} value={query.type} onChange={(value) => updateQuery({ type: value })} />
                            </div>
                            <div className="lg:w-auto lg:min-w-[128px] lg:shrink-0">
                                <Select aria-label={c.category} prefix={c.filterCategory} options={categoryOptions} value={query.category} onChange={(value) => updateQuery({ category: value })} />
                            </div>
                        </div>
                        <Button variant="ghost" size="sm" className="lg:ml-auto" disabled={!filteredNow} onClick={clearFilters}>
                            {c.clearFilters}
                        </Button>
                    </>
                }
                label={c.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={c.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filteredNow}
                emptyTitle={c.emptyTitle}
                emptyAction={
                    <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                        <Plus aria-hidden="true" size={16} />
                        {c.emptyAction}
                    </Link>
                }
                noResultsTitle={c.noResults(query.q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clearFilters}>
                        {c.clearFilters}
                    </Button>
                }
                sort={query.sort}
                onSortChange={(sort) => updateQuery({ sort })}
                selectable
                bulkActions={bulkActions}
                resetKey={`${queryToSearch(query)}|${state.status}`}
                rowMenu={rowMenu}
                footer={state.status === 'ready' && total > 0 ? <Pagination page={page} pageSize={PAGE_SIZE} total={total} unit={c.unit} onPageChange={(next) => updateQuery({ page: next })} /> : null}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                title={c.deleteTitle}
                details={
                    one
                        ? [
                              { label: c.deleteCourse, value: `${one.courseCode} · ${one.title}` },
                              { label: c.deleteRounds, value: c.roundsCount((one.cohorts || []).length) },
                              ...(one.enrollmentCount !== undefined ? [{ label: c.deleteEnrolments, value: c.people(one.enrollmentCount) }] : []),
                          ]
                        : []
                }
                warning={c.deleteWarning}
                confirmLabel={c.deleteConfirm}
                onCancel={closeDialog}
                onConfirm={() => runDelete(dialog, { single: true })}
            />

            <Modal
                open={dialog?.kind === 'blocked'}
                onClose={closeDialog}
                title={c.blockedTitle}
                tone="danger"
                size="sm"
                icon={CircleAlert}
                footer={
                    <>
                        <Button variant="secondary" onClick={closeDialog}>
                            {c.close}
                        </Button>
                        {ROUNDS_READY && one ? <Button onClick={() => router.push(ROUTES.rounds(one.id))}>{c.viewRounds}</Button> : null}
                    </>
                }
            >
                {one ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{c.deleteCourse}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{one.title}</dd>
                            <dt className="text-ink-3">{c.deleteRounds}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{c.roundsCount((one.cohorts || []).length)}</dd>
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                            <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                            <p className="m-0 min-w-0">{c.blockedNote}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>

            <ConfirmDialog
                open={dialog?.kind === 'publish'}
                icon={Send}
                title={c.bulkPublishTitle(publishable.length)}
                details={[
                    { label: c.bulkCourses, value: summariseCodes(publishable, c.andMore) },
                    { label: c.bulkSetTo, value: c.bulkPublishSet },
                    ...(publishable.length < dialogCourses.length ? [{ label: c.bulkSkipped, value: c.bulkSkippedPublish(dialogCourses.length - publishable.length) }] : []),
                ]}
                confirmLabel={c.bulkPublishConfirm(publishable.length)}
                onCancel={closeDialog}
                onConfirm={() => runPatch('publish', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'hide'}
                icon={Eye}
                title={c.bulkHideTitle(hideable.length)}
                details={[
                    { label: c.bulkCourses, value: summariseCodes(hideable, c.andMore) },
                    { label: c.bulkSetTo, value: c.bulkHideSet },
                    ...(hideable.length < dialogCourses.length ? [{ label: c.bulkSkipped, value: c.bulkSkippedHide(dialogCourses.length - hideable.length) }] : []),
                ]}
                confirmLabel={c.bulkHideConfirm(hideable.length)}
                onCancel={closeDialog}
                onConfirm={() => runPatch('hide', dialog)}
            />

            <ConfirmDialog
                open={dialog?.kind === 'bulk-delete'}
                tone="danger"
                title={c.bulkDeleteTitle(dialogCourses.length)}
                details={[{ label: c.bulkCourses, value: summariseCodes(dialogCourses, c.andMore) }]}
                warning={c.bulkDeleteWarning}
                confirmLabel={c.bulkDeleteConfirm(dialogCourses.length)}
                onCancel={closeDialog}
                onConfirm={() => runDelete(dialog, { single: false })}
            />
        </AdminShell>
    );
}
