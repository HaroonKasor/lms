'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, Search, Trash2, Undo2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Button, ConfirmDialog, DataTable, Input, Pagination, Select, StatusPill, buttonClasses, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { updatedText } from '@/components/admin/books/model';
import { ROUTES, deletePackage, getPackage, listCourses, listPackages, unpublishPackage } from './api';
import UsageBlocked from './UsageBlocked';
import { lp } from './strings';

const PAGE_SIZE = 20;

/**
 * P1.1 list (Figma 340:27877), P1.2 empty (340:28350), P1.3 loading / error /
 * no results (340:28600), delete P3.4 (344:30083), delete blocked P3.5
 * (344:30563), unpublish. The API returns the whole owner-scoped list, so
 * search, filters and paging run here. Delete is offered only for drafts (a
 * published package → 409 PACKAGE_PUBLISHED); a package that sections use
 * (usageCount, or a 409 PACKAGE_IN_USE race) opens P3.5 with its usage.
 */
export default function PackageList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', items: [], error: null });
    const [names, setNames] = useState(() => new Map());
    const [searchText, setSearchText] = useState('');
    const [status, setStatus] = useState('');
    const [course, setCourse] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'unpublish' | 'blocked', item, mode?, usage? }
    const seq = useRef(0);

    const fetchList = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return listPackages().then((result) => {
            if (mine !== seq.current) return;
            if (check(result)) {
                setState({ status: 'error', items: [], error: null });
                return;
            }
            if (result.ok && Array.isArray(result.data?.packages)) setState({ status: 'ready', items: result.data.packages, error: null });
            else setState({ status: 'error', items: [], error: result.error?.message || null });
        });
    }, [check]);

    useEffect(() => {
        fetchList();
        listCourses().then((result) => {
            if (result.ok && Array.isArray(result.data?.courses)) setNames(new Map(result.data.courses.map((c) => [Number(c.id), String(c.title || '')])));
        });
    }, [fetchList]);

    const reload = () => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    };

    const q = searchText.trim();
    const filtered = useMemo(() => {
        const needle = q.toLocaleLowerCase('th');
        return state.items.filter((item) => {
            if (status && item.status !== status) return false;
            if (course && String(item.courseId) !== course) return false;
            return !needle || String(item.title || '').toLocaleLowerCase('th').includes(needle);
        });
    }, [state.items, q, status, course]);
    const last = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(page, last);
    const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const isFiltered = Boolean(q || status || course);
    const clear = () => {
        setSearchText('');
        setStatus('');
        setCourse('');
        setPage(1);
    };
    const courseName = (id) => names.get(Number(id)) || lp.courseFallback(id);

    const blocked = (item, mode, usage) => setDialog({ kind: 'blocked', item, mode, usage: Array.isArray(usage) ? usage : [] });

    // usageCount > 0: read where it is used (GET …/:id usage[]) and show P3.5.
    async function openDelete(item) {
        if (!(Number(item.usageCount) > 0)) {
            setDialog({ kind: 'delete', item });
            return;
        }
        const result = await getPackage(item.id);
        if (check(result)) return;
        if (!result.ok) {
            toast.error(result.error?.message || lp.usageLoadError);
            if (result.status === 404) reload();
            return;
        }
        const usage = result.data?.package?.usage;
        if (Array.isArray(usage) && usage.length) blocked(item, 'delete', usage);
        else setDialog({ kind: 'delete', item });
    }

    async function runDelete(item) {
        const result = await deletePackage(item.id);
        if (check(result)) {
            setDialog(null);
            return;
        }
        if (result.status === 409 && result.error?.code === 'PACKAGE_IN_USE') {
            blocked(item, 'delete', result.data?.error?.usage);
            reload();
            return;
        }
        if (!result.ok) {
            toast.error(result.error?.message || lp.failed);
            setDialog(null);
            if (result.status === 404 || result.status === 409) reload();
            return;
        }
        toast.success(lp.deleted);
        setDialog(null);
        reload();
    }

    async function runUnpublish(item) {
        const result = await unpublishPackage(item.id);
        if (check(result)) {
            setDialog(null);
            return;
        }
        if (result.status === 409 && result.error?.code === 'PACKAGE_IN_USE') {
            blocked(item, 'unpublish', result.data?.error?.usage);
            return;
        }
        if (!result.ok) {
            toast.error(result.error?.message || lp.failed);
            setDialog(null);
            if (result.status === 404 || result.status === 409) reload();
            return;
        }
        toast.success(lp.unpublished);
        setDialog(null);
        reload();
    }

    const columns = [
        {
            key: 'title',
            header: lp.colTitle,
            role: 'primary',
            width: '34%',
            cell: (row) => (
                <Link href={ROUTES.edit(row.id)} className="block truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                    {row.title}
                </Link>
            ),
        },
        {
            key: 'status',
            header: lp.colStatus,
            role: 'status',
            width: '17%',
            cell: (row) => {
                if (row.status !== 'published') return <StatusPill tone="neutral">{lp.statusDraft}</StatusPill>;
                return row.editedAfterPublish ? <StatusPill tone="warning">{lp.statusEdited}</StatusPill> : <StatusPill tone="success">{lp.statusPublished}</StatusPill>;
            },
        },
        { key: 'pages', header: lp.colPages, width: '11%', align: 'end', cell: (row) => <span className="tabular-nums">{Number(row.pageCount || 0).toLocaleString('th-TH')}</span> },
        { key: 'course', header: lp.colCourse, width: '22%', cell: (row) => <Badge className="max-w-full truncate border border-line bg-surface">{courseName(row.courseId)}</Badge> },
        { key: 'updated', header: lp.colUpdated, width: '16%', cell: (row) => <span className="tabular-nums">{updatedText(row.updatedAt)}</span> },
    ];

    const rowMenu = (row) => {
        const published = row.status === 'published';
        return [
            { label: lp.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
            { label: lp.menuUnpublish, icon: Undo2, disabled: !published, reason: published ? undefined : lp.notPublished, onSelect: () => setDialog({ kind: 'unpublish', item: row }) },
            { type: 'separator' },
            {
                label: lp.menuDelete,
                icon: Trash2,
                tone: 'danger',
                disabled: published,
                reason: published ? lp.unpublishFirst : undefined,
                onSelect: () => openDelete(row),
            },
        ];
    };

    const courseIds = [...new Set(state.items.map((item) => String(item.courseId)))];
    const target = dialog?.item;

    return (
        <AdminShell
            user={user}
            title={lp.pageTitle}
            actions={
                <Link href={ROUTES.create} className={buttonClasses({ variant: 'primary' })}>
                    <Plus aria-hidden="true" size={18} />
                    {lp.create}
                </Link>
            }
        >
            <DataTable
                label={lp.tableLabel}
                toolbar={
                    <>
                        <div className="w-full sm:w-[360px]">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={lp.searchLabel}
                                placeholder={lp.searchPlaceholder}
                                value={searchText}
                                maxLength={100}
                                onChange={(event) => {
                                    setSearchText(event.target.value);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="sm:min-w-[170px]">
                            <Select
                                aria-label={lp.filterStatus}
                                prefix={lp.filterStatus}
                                options={[{ value: '', label: lp.filterAll }, { value: 'published', label: lp.statusPublished }, { value: 'draft', label: lp.statusDraft }]}
                                value={status}
                                onChange={(next) => {
                                    setStatus(next);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="sm:min-w-[170px] sm:max-w-[280px]">
                            <Select
                                aria-label={lp.filterCourse}
                                prefix={lp.filterCourse}
                                options={[{ value: '', label: lp.filterAll }, ...courseIds.map((id) => ({ value: id, label: courseName(id) }))]}
                                value={course}
                                onChange={(next) => {
                                    setCourse(next);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="hidden flex-1 sm:block" />
                        <Button variant="ghost" disabled={!isFiltered} onClick={clear}>
                            {lp.clearFilters}
                        </Button>
                    </>
                }
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={lp.loadError}
                errorMessage={state.error}
                onRetry={reload}
                isFiltered={isFiltered}
                emptyTitle={lp.emptyTitle}
                emptyAction={
                    <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                        <Plus aria-hidden="true" size={16} />
                        {lp.create}
                    </Link>
                }
                noResultsTitle={lp.noResults(q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clear}>
                        {lp.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                footer={state.status === 'ready' && filtered.length > 0 ? <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} unit={lp.unit} onPageChange={setPage} /> : null}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                size="md"
                title={target ? lp.deleteTitle(target.title) : ''}
                details={target ? [
                    { label: lp.deleteLesson, value: target.title },
                    { label: lp.deletePages, value: lp.pages(target.pageCount) },
                    { label: lp.deleteCourse, value: courseName(target.courseId) },
                ] : []}
                warning={target ? lp.deleteWarning : ''}
                warningTone="danger"
                confirmLabel={lp.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runDelete(target)}
            />
            <ConfirmDialog
                open={dialog?.kind === 'unpublish'}
                size="md"
                icon={Undo2}
                title={target ? lp.unpublishTitle(target.title) : ''}
                details={target ? [
                    { label: lp.deleteLesson, value: target.title },
                    { label: lp.unpublishStatus, value: lp.statusDraft },
                    { label: lp.deleteCourse, value: courseName(target.courseId) },
                ] : []}
                warning={lp.unpublishWarning}
                confirmLabel={lp.unpublishConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runUnpublish(target)}
            />
            <UsageBlocked open={dialog?.kind === 'blocked'} mode={dialog?.mode} title={target?.title} usage={dialog?.usage} onClose={() => setDialog(null)} />
            {session.dialog}
        </AdminShell>
    );
}
