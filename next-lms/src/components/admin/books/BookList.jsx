'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, CircleAlert, EyeOff, ExternalLink, GraduationCap, Pencil, Search, Trash2, TriangleAlert, Upload, Undo2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Button, ConfirmDialog, DataTable, Input, Modal, Pagination, Select, StatusPill, buttonClasses, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { coverColour } from '@/components/books/model';
import { ROUTES, deleteBook, getBook, hideBook, listBooks, listCourses, publishBook, updateBook } from './api';
import { PAGE_SIZE, deleteBlocked, filterBooks, pageOf, rowStatus, updatedText } from './model';
import { eb } from './strings';

const STATUS_TONE = {
    published: { tone: 'success', label: eb.statusPublished },
    draft: { tone: 'neutral', label: eb.statusDraft },
    hidden: { tone: 'neutral', label: eb.statusHidden, icon: EyeOff },
};

/** 40×52 book tile (Figma E1.1 row icon): the uploaded cover, or the cover colour with a book icon. */
export function BookThumb({ book }) {
    if (book?.coverUrl) {
        return (
            <span aria-hidden="true" className="block h-[52px] w-10 shrink-0 overflow-hidden rounded-control-sm bg-muted">
                <img src={book.coverUrl} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
            </span>
        );
    }
    return (
        <span aria-hidden="true" style={{ backgroundColor: coverColour(book?.id) }} className="inline-flex h-[52px] w-10 shrink-0 items-center justify-center rounded-control-sm text-on-brand">
            <BookOpen size={20} />
        </span>
    );
}

export function CourseChips({ ids, names }) {
    if (!ids?.length) return <span className="text-body-sm text-ink-3">{eb.notBound}</span>;
    const [first, ...rest] = ids;
    return (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Badge className="border border-line bg-surface">{names.get(first) || eb.courseFallback(first)}</Badge>
            {rest.length ? <Badge className="border border-line bg-surface tabular-nums">{eb.moreCourses(rest.length)}</Badge> : null}
        </span>
    );
}

/** E3.1: a book that courses still use cannot be deleted. One button: close. */
function DeleteBlocked({ book, names, onClose }) {
    const ids = book?.courseIds || [];
    return (
        <Modal open={Boolean(book)} onClose={onClose} title={eb.blockedTitle(ids.length)} tone="danger" icon={CircleAlert} size="md" footer={<Button variant="secondary" onClick={onClose}>{eb.close}</Button>}>
            <div className="flex flex-col gap-3">
                <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3">
                    <dt className="text-body-sm text-ink-2">{eb.blockedBook}</dt>
                    <dd className="m-0 min-w-0 break-words text-body font-medium text-ink">{book?.title}</dd>
                </dl>
                <p className="m-0 text-body-sm text-ink-2">{eb.blockedCourses}</p>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {ids.map((id) => (
                        <li key={id} className="flex items-center gap-2.5 rounded-control bg-subtle px-3 py-2.5 text-body text-ink">
                            <GraduationCap aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                            <span className="min-w-0 break-words">{names.get(id) || eb.courseFallback(id)}</span>
                        </li>
                    ))}
                </ul>
                <div className="flex items-start gap-2.5 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                    <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{eb.blockedWarning(ids.length)}</p>
                </div>
            </div>
        </Modal>
    );
}

/**
 * E1.1 list (Figma 345:30579), E1.2 empty (345:31108), E1.3 loading / error /
 * no results (345:31355), row menu E1.1, dialogs E3.1–E3.3. The API returns
 * the whole owner-scoped list, so search, filter and paging run here.
 */
export default function BookList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', books: [], error: null });
    const [names, setNames] = useState(() => new Map());
    const [searchText, setSearchText] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'blocked' | 'unpublish', book }
    const seq = useRef(0);

    const fetchList = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return listBooks().then((result) => {
            if (mine !== seq.current) return;
            if (check(result)) {
                setState({ status: 'error', books: [], error: null });
                return;
            }
            if (result.ok && Array.isArray(result.data?.books)) setState({ status: 'ready', books: result.data.books, error: null });
            else setState({ status: 'error', books: [], error: result.error?.message || null });
        });
    }, [check]);

    useEffect(() => {
        fetchList();
        listCourses().then((result) => {
            if (!result.ok || !Array.isArray(result.data?.courses)) return;
            setNames(new Map(result.data.courses.map((course) => [Number(course.id), String(course.title || '')])));
        });
    }, [fetchList]);

    const reload = () => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    };

    const q = searchText.trim();
    const filtered = useMemo(() => filterBooks(state.books, { q, status }), [state.books, q, status]);
    const view = pageOf(filtered, page);
    const isFiltered = Boolean(q || status);
    const clear = () => {
        setSearchText('');
        setStatus('');
        setPage(1);
    };

    const fail = (result) => {
        if (check(result)) return true;
        if (result.ok) return false;
        toast.error(result.error?.message || eb.failed);
        if (result.status === 404) reload();
        return true;
    };

    async function publish(book) {
        const result = await publishBook(book.id);
        if (fail(result)) return;
        toast.success(eb.published);
        reload();
    }

    async function hide(book) {
        const result = await hideBook(book.id);
        if (fail(result)) return;
        toast.success(eb.hidden);
        reload();
    }

    async function runUnpublish(book) {
        const result = await updateBook(book.id, { status: 'draft' });
        if (fail(result)) {
            setDialog(null);
            return;
        }
        toast.success(eb.unpublished);
        setDialog(null);
        reload();
    }

    // Re-read the book before deleting: a course may have been bound since the list loaded.
    // The server also refuses a book a course SECTION uses (409 BOOK_IN_USE + courseIds),
    // which the book's own courseIds do not show: that opens E3.1 with the server's list.
    async function runDelete(book) {
        const fresh = await getBook(book.id);
        if (fail(fresh)) {
            setDialog(null);
            return;
        }
        const current = fresh.data?.book || book;
        if (deleteBlocked(current)) {
            setDialog({ kind: 'blocked', book: current });
            return;
        }
        const result = await deleteBook(book.id);
        if (result.status === 409 && result.error?.code === 'BOOK_IN_USE') {
            const ids = (Array.isArray(result.data?.error?.courseIds) ? result.data.error.courseIds : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
            setDialog({ kind: 'blocked', book: { ...current, courseIds: ids } });
            return;
        }
        if (fail(result)) {
            setDialog(null);
            return;
        }
        toast.success(eb.deleted);
        setDialog(null);
        reload();
    }

    const columns = [
        {
            key: 'title',
            header: eb.colBook,
            role: 'primary',
            width: '32%',
            cell: (row) => (
                <span className="flex min-w-0 items-center gap-3">
                    <BookThumb book={row} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                        <Link href={ROUTES.edit(row.id)} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                            {row.title}
                        </Link>
                        <span className="truncate text-caption text-ink-3">{row.author}</span>
                    </span>
                </span>
            ),
        },
        {
            key: 'format',
            header: eb.colFormat,
            width: '10%',
            cell: (row) => (row.hasPdf ? <StatusPill tone="neutral">{eb.formatPdf}</StatusPill> : <span className="text-ink-3">{eb.noFile}</span>),
        },
        { key: 'pages', header: eb.colPages, width: '11%', align: 'end', cell: (row) => <span className="tabular-nums">{row.hasPdf ? eb.pages(row.pageCount) : eb.noFile}</span> },
        {
            key: 'status',
            header: eb.colStatus,
            role: 'status',
            width: '15%',
            cell: (row) => {
                const pill = STATUS_TONE[rowStatus(row)];
                return <StatusPill tone={pill.tone} icon={pill.icon}>{pill.label}</StatusPill>;
            },
        },
        { key: 'courses', header: eb.colCourses, width: '18%', cell: (row) => <CourseChips ids={row.courseIds || []} names={names} /> },
        { key: 'updated', header: eb.colUpdated, width: '14%', cell: (row) => <span className="tabular-nums">{updatedText(row.updatedAt)}</span> },
    ];

    const rowMenu = (row) => {
        const used = (row.courseIds || []).length;
        return [
            { label: eb.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
            {
                label: eb.menuOpen,
                icon: ExternalLink,
                disabled: !row.hasPdf,
                reason: row.hasPdf ? undefined : eb.menuOpenNoFile,
                onSelect: () => window.open(ROUTES.reader(row.id), '_blank', 'noopener,noreferrer'),
            },
            row.status === 'published'
                ? { label: eb.menuUnpublish, icon: Undo2, onSelect: () => setDialog({ kind: 'unpublish', book: row }) }
                : { label: eb.menuPublish, icon: Upload, disabled: !row.hasPdf, reason: row.hasPdf ? undefined : eb.pdfRequired, onSelect: () => publish(row) },
            {
                label: eb.menuHide,
                icon: EyeOff,
                disabled: row.visibility === 'hidden',
                reason: row.visibility === 'hidden' ? eb.menuHidden : undefined,
                onSelect: () => hide(row),
            },
            { type: 'separator' },
            {
                label: eb.menuDelete,
                icon: Trash2,
                tone: 'danger',
                disabled: used > 0,
                reason: used > 0 ? eb.usedIn(used) : undefined,
                onSelect: () => setDialog({ kind: 'delete', book: row }),
            },
        ];
    };

    const statusOptions = [
        { value: '', label: eb.filterAll },
        { value: 'published', label: eb.statusPublished },
        { value: 'draft', label: eb.statusDraft },
        { value: 'hidden', label: eb.statusHidden },
    ];
    const target = dialog?.book;

    return (
        <AdminShell
            user={user}
            title={eb.pageTitle}
            actions={
                <Link href={ROUTES.create} className={buttonClasses({ variant: 'primary' })}>
                    <Upload aria-hidden="true" size={18} />
                    {eb.create}
                </Link>
            }
        >
            <DataTable
                label={eb.tableLabel}
                toolbar={
                    <>
                        <div className="w-full sm:w-[360px]">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={eb.searchLabel}
                                placeholder={eb.searchPlaceholder}
                                value={searchText}
                                maxLength={100}
                                onChange={(event) => {
                                    setSearchText(event.target.value);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="sm:w-auto sm:min-w-[170px]">
                            <Select
                                aria-label={eb.filterStatus}
                                prefix={eb.filterStatus}
                                options={statusOptions}
                                value={status}
                                onChange={(next) => {
                                    setStatus(next);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <div className="hidden flex-1 sm:block" />
                        <Button variant="ghost" disabled={!isFiltered} onClick={clear}>
                            {eb.clearFilters}
                        </Button>
                    </>
                }
                columns={columns}
                rows={view.rows}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={eb.loadError}
                errorMessage={state.error}
                onRetry={reload}
                isFiltered={isFiltered}
                emptyTitle={eb.emptyTitle}
                emptyAction={
                    <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                        <Upload aria-hidden="true" size={16} />
                        {eb.create}
                    </Link>
                }
                noResultsTitle={eb.noResults(q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clear}>
                        {eb.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                footer={
                    state.status === 'ready' && view.total > 0 ? (
                        <Pagination page={view.page} pageSize={PAGE_SIZE} total={view.total} unit={eb.unit} onPageChange={setPage} />
                    ) : null
                }
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                size="md"
                title={target ? eb.deleteTitle(target.title) : ''}
                details={target ? [
                    { label: eb.deleteFormat, value: target.hasPdf ? `${eb.formatPdf} · ${eb.pages(target.pageCount)}` : eb.noFile },
                    { label: eb.deleteCourses, value: eb.none },
                ] : []}
                warning={eb.deleteWarning}
                warningTone="danger"
                confirmLabel={eb.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runDelete(target)}
            />
            <ConfirmDialog
                open={dialog?.kind === 'unpublish'}
                size="md"
                icon={Undo2}
                title={target ? eb.unpublishTitle(target.title) : ''}
                details={target ? [
                    { label: eb.unpublishStatus, value: eb.statusDraft },
                    { label: eb.unpublishCourses, value: eb.unpublishCount((target.courseIds || []).length) },
                ] : []}
                warning={eb.unpublishWarning}
                confirmLabel={eb.unpublishConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runUnpublish(target)}
            />
            <DeleteBlocked book={dialog?.kind === 'blocked' ? target : null} names={names} onClose={() => setDialog(null)} />
            {session.dialog}
        </AdminShell>
    );
}
