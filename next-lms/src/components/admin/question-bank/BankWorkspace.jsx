'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, ArchiveRestore, Download, FileUp, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ConfirmDialog, DataTable, ErrorState, Field, Input, Menu, Modal, Pagination, Select, Skeleton, Badge, buttonClasses, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { FormCard } from '@/components/admin/common/FormCard';
import { QB_ROUTES, archiveQuestion, createCategory, deleteCategory, downloadCsv, exportPath, getBank, listQuestions, updateCategory, updateQuestion } from './api';
import { DIFFICULTIES, TYPES, qbErrorText } from './model';
import { DifficultyPill } from './parts';
import { q } from './strings';

const PAGE_SIZE = 20;
const ID = /^\d{1,12}$/;

export function parseWorkspaceQuery(params) {
    const pick = (key, list) => (list.includes(params.get(key)) ? params.get(key) : '');
    const page = Number(params.get('page'));
    return {
        categoryId: ID.test(String(params.get('cat') || '')) ? String(params.get('cat')) : '',
        type: pick('type', TYPES),
        difficulty: pick('diff', DIFFICULTIES),
        status: params.get('status') === 'archived' ? 'archived' : 'active',
        q: String(params.get('q') || '').slice(0, 100),
        page: Number.isInteger(page) && page > 0 ? page : 1,
    };
}
function toSearch(bankId, query) {
    const p = new URLSearchParams({ bank: String(bankId) });
    if (query.categoryId) p.set('cat', query.categoryId);
    if (query.type) p.set('type', query.type);
    if (query.difficulty) p.set('diff', query.difficulty);
    if (query.status !== 'active') p.set('status', query.status);
    if (query.q) p.set('q', query.q);
    if (query.page > 1) p.set('page', String(query.page));
    return `?${p}`;
}

function CategoryDialog({ bankId, category, onClose, onSaved }) {
    const toast = useToast();
    const [name, setName] = useState(category?.name || '');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const ref = useRef(null);
    const submit = async (event) => {
        event.preventDefault();
        if (busy) return;
        const text = name.trim();
        if (!text || text.length > 120) {
            setError(q.err.category);
            return;
        }
        setBusy(true);
        const res = category ? await updateCategory(bankId, category.id, { name: text }) : await createCategory(bankId, { name: text });
        setBusy(false);
        if (!res.ok) {
            if (res.error?.field === 'name' || res.error?.code === 'CATEGORY_EXISTS') setError(qbErrorText(res));
            else toast.error(qbErrorText(res));
            return;
        }
        toast.success(category ? q.categorySaved : q.categoryCreated);
        onSaved();
    };
    return (
        <Modal
            open
            onClose={() => !busy && onClose()}
            dismissible={!busy}
            title={category ? q.editCategory : q.addCategory}
            size="sm"
            initialFocusRef={ref}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={busy}>
                        {q.cancel}
                    </Button>
                    <Button type="submit" form="qb-category-form" loading={busy}>
                        {category ? q.save : q.addCategory}
                    </Button>
                </>
            }
        >
            <form id="qb-category-form" onSubmit={submit} noValidate>
                <Field label={q.categoryName} required error={error}>
                    <Input
                        ref={ref}
                        value={name}
                        maxLength={120}
                        onChange={(e) => {
                            setName(e.target.value);
                            setError(null);
                        }}
                    />
                </Field>
            </form>
        </Modal>
    );
}

/**
 * One bank: its categories (with counts per difficulty) beside its
 * questions. Filters and paging run on the server and live in the URL. The
 * list carries no answer keys; they show only in the question editor.
 */
export default function BankWorkspace({ user, bankId }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const [bank, setBank] = useState({ status: 'loading', bank: null, categories: [], error: null });
    const [query, setQuery] = useState(() => parseWorkspaceQuery(params));
    const [searchText, setSearchText] = useState(query.q);
    const [list, setList] = useState({ status: 'loading', rows: [], total: 0, error: null });
    const [dialog, setDialog] = useState(null);
    const seq = useRef(0);

    const applyBank = useCallback((res) => {
        if (res.ok && res.data?.bank) setBank({ status: 'ready', bank: res.data.bank, categories: res.data.categories || [], error: null });
        else setBank({ status: 'error', bank: null, categories: [], error: res.error });
    }, []);
    const fetchBank = useCallback(() => getBank(bankId).then(applyBank), [bankId, applyBank]);
    useEffect(() => {
        fetchBank();
    }, [fetchBank]);

    const applyList = useCallback((id, res) => {
        if (id !== seq.current) return;
        if (res.ok && Array.isArray(res.data?.items)) setList({ status: 'ready', rows: res.data.items, total: Number(res.data.total || 0), error: null });
        else setList({ status: 'error', rows: [], total: 0, error: res.error?.message || null });
    }, []);
    const fetchList = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return listQuestions(bankId, { categoryId: query.categoryId, type: query.type, difficulty: query.difficulty, status: query.status, q: query.q, page: query.page, pageSize: PAGE_SIZE }).then((res) =>
            applyList(id, res),
        );
    }, [bankId, query, applyList]);
    const loadList = useCallback(() => {
        setList((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    }, [fetchList]);
    useEffect(() => {
        fetchList();
    }, [fetchList]);

    const update = useCallback((patch) => setQuery((prev) => ({ ...prev, ...patch, page: 'page' in patch ? patch.page : 1 })), []);
    useEffect(() => {
        const next = `${QB_ROUTES.banks}${toSearch(bankId, query)}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [bankId, query]);
    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => update({ q: searchText.trim().slice(0, 100) }), 300);
        return () => clearTimeout(timer);
    }, [searchText, query.q, update]);

    const refreshAll = () => {
        fetchBank();
        loadList();
    };

    async function setArchived(row, archived) {
        if (!row) return;
        const res = archived ? await archiveQuestion(row.id) : await updateQuestion(row.id, { status: 'active' });
        setDialog(null);
        if (!res.ok) {
            toast.error(qbErrorText(res));
            return;
        }
        toast.success(archived ? q.questionArchived : q.questionRestored);
        refreshAll();
    }

    async function removeCategory(category) {
        if (!category) return;
        const res = await deleteCategory(bankId, category.id);
        setDialog(null);
        if (!res.ok) {
            toast.error(qbErrorText(res));
            return;
        }
        toast.success(q.categoryDeleted);
        if (query.categoryId === String(category.id)) update({ categoryId: '' });
        fetchBank();
    }

    async function exportCsv() {
        const ok = await downloadCsv(exportPath(bankId), `question-bank-${bankId}.csv`);
        if (!ok) toast.error(q.exportFailed);
    }

    const shell = { user, activeHref: QB_ROUTES.banks, breadcrumb: <Breadcrumb items={[{ label: q.title, href: QB_ROUTES.banks }]} /> };
    if (bank.status !== 'ready') {
        const final = bank.error?.code === 'BANK_NOT_FOUND';
        return (
            <AdminShell {...shell} title={q.title}>
                {bank.status === 'loading' ? (
                    <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
                        <Skeleton height={320} className="w-full" rounded="rounded-card" />
                        <Skeleton height={480} className="w-full" rounded="rounded-card" />
                    </div>
                ) : (
                    <div className="rounded-card border border-line bg-surface">
                        <ErrorState title={q.bankError} message={bank.error?.message} onRetry={final ? undefined : fetchBank} />
                        {final ? (
                            <div className="flex justify-center pb-8">
                                <Link href={QB_ROUTES.banks} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                    {q.backToBanks}
                                </Link>
                            </div>
                        ) : null}
                    </div>
                )}
            </AdminShell>
        );
    }

    const categories = bank.categories;
    const categoryName = (id) => categories.find((c) => String(c.id) === String(id))?.name || '—';
    const filtering = Boolean(query.q || query.type || query.difficulty || query.status !== 'active' || query.categoryId);
    const archivedBank = bank.bank.status === 'archived';

    const columns = [
        {
            key: 'stem',
            header: q.colStem,
            role: 'primary',
            width: '44%',
            cell: (row) => (
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="line-clamp-2 text-ink [overflow-wrap:anywhere]">{row.stem}</span>
                    <span className="text-body-sm text-ink-3">{categoryName(row.categoryId)}</span>
                </span>
            ),
        },
        { key: 'type', header: q.colType, width: '15%', cell: (row) => <Badge>{q.type[row.type] || row.type}</Badge> },
        { key: 'difficulty', header: q.colDifficulty, role: 'status', width: '13%', cell: (row) => (row.status === 'archived' ? <Badge>{q.archivedBadge}</Badge> : <DifficultyPill value={row.difficulty} />) },
        { key: 'points', header: q.colPoints, width: '10%', align: 'end', cell: (row) => Number(row.points).toLocaleString('th-TH') },
        { key: 'usage', header: q.colUsage, width: '10%', align: 'end', cell: (row) => Number(row.usageCount || 0).toLocaleString('th-TH') },
    ];
    const rowMenu = (row) => [
        { label: q.edit, icon: Pencil, onSelect: () => router.push(QB_ROUTES.question(bankId, row.id)) },
        { type: 'separator' },
        row.status === 'archived'
            ? { label: q.restoreQuestion, icon: ArchiveRestore, onSelect: () => setArchived(row, false) }
            : { label: q.archiveQuestion, icon: Archive, tone: 'danger', onSelect: () => setDialog({ kind: 'archive-question', row }) },
    ];

    const catButton = (id, label, count, extra) => {
        const active = query.categoryId === id;
        return (
            <li key={id || 'all'} className="flex items-center gap-1">
                <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => update({ categoryId: id })}
                    className={cx('flex min-w-0 flex-1 flex-col rounded-control px-3 py-2 text-left', focusRing, active ? 'bg-brand-soft text-brand-strong' : 'text-ink ui-hover:bg-subtle')}
                >
                    <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-body font-medium">{label}</span>
                        <span className="shrink-0 text-body-sm tabular-nums text-ink-3">{Number(count).toLocaleString('th-TH')}</span>
                    </span>
                    {extra ? <span className="text-caption text-ink-3">{extra}</span> : null}
                </button>
                {id ? (
                    <Menu
                        label={q.categoryMenu(label)}
                        items={[
                            { label: q.edit, icon: Pencil, onSelect: () => setDialog({ kind: 'category', category: categories.find((c) => String(c.id) === id) }) },
                            { type: 'separator' },
                            { label: q.deleteCategoryTitle, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ kind: 'delete-category', category: categories.find((c) => String(c.id) === id) }) },
                        ]}
                    />
                ) : null}
            </li>
        );
    };
    const total = categories.reduce((s, c) => s + (c.questionCount || 0), 0);

    return (
        <AdminShell
            {...shell}
            title={bank.bank.title}
            actions={
                <>
                    <Button variant="secondary" leadingIcon={Download} onClick={exportCsv}>
                        {q.exportCsv}
                    </Button>
                    <Button variant="secondary" leadingIcon={FileUp} onClick={() => router.push(QB_ROUTES.importer(bankId))} disabled={archivedBank}>
                        {q.importCsv}
                    </Button>
                    <Button leadingIcon={Plus} onClick={() => router.push(`${QB_ROUTES.newQuestion(bankId)}${query.categoryId ? `&cat=${query.categoryId}` : ''}`)} disabled={archivedBank}>
                        {q.addQuestion}
                    </Button>
                </>
            }
        >
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
                <FormCard
                    title={q.categories}
                    bodyClassName="gap-2 !px-3 !pt-3"
                    extra={
                        <Button size="sm" variant="ghost" leadingIcon={Plus} className="ml-auto" onClick={() => setDialog({ kind: 'category', category: null })} disabled={archivedBank}>
                            {q.addCategory}
                        </Button>
                    }
                >
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {catButton('', q.allCategories, total)}
                        {categories.map((c) => catButton(String(c.id), c.name, c.questionCount || 0, q.byDifficulty(c.byDifficulty || { easy: 0, medium: 0, hard: 0 })))}
                    </ul>
                </FormCard>

                <DataTable
                    toolbar={
                        <>
                            <div className="w-full lg:w-[280px] lg:shrink-0">
                                <Input
                                    type="search"
                                    leadingIcon={Search}
                                    aria-label={q.questionsSearch}
                                    placeholder={q.questionsSearch}
                                    value={searchText}
                                    maxLength={100}
                                    onChange={(e) => setSearchText(e.target.value)}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3 sm:flex">
                                <div className="min-w-0 sm:min-w-[150px]">
                                    <Select
                                        aria-label={q.colType}
                                        prefix={q.filterType}
                                        options={[{ value: '', label: q.filterAll }, ...TYPES.map((t) => ({ value: t, label: q.type[t] }))]}
                                        value={query.type}
                                        onChange={(v) => update({ type: v })}
                                    />
                                </div>
                                <div className="min-w-0 sm:min-w-[140px]">
                                    <Select
                                        aria-label={q.colDifficulty}
                                        prefix={q.filterDifficulty}
                                        options={[{ value: '', label: q.filterAll }, ...DIFFICULTIES.map((d) => ({ value: d, label: q.difficulty[d] }))]}
                                        value={query.difficulty}
                                        onChange={(v) => update({ difficulty: v })}
                                    />
                                </div>
                                <div className="col-span-2 min-w-0 sm:col-span-1 sm:min-w-[140px]">
                                    <Select
                                        aria-label={q.colStatus}
                                        prefix={q.filterStatus}
                                        options={[
                                            { value: 'active', label: q.status.active },
                                            { value: 'archived', label: q.status.archived },
                                        ]}
                                        value={query.status}
                                        onChange={(v) => update({ status: v })}
                                    />
                                </div>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="lg:ml-auto"
                                disabled={!filtering}
                                onClick={() => {
                                    setSearchText('');
                                    setQuery({ categoryId: '', type: '', difficulty: '', status: 'active', q: '', page: 1 });
                                }}
                            >
                                {q.clearFilters}
                            </Button>
                        </>
                    }
                    label={q.questionsTable}
                    columns={columns}
                    rows={list.rows}
                    rowLabel={(row) => row.stem.slice(0, 60)}
                    onRowClick={(row) => router.push(QB_ROUTES.question(bankId, row.id))}
                    status={list.status}
                    errorTitle={q.questionsError}
                    errorMessage={list.error}
                    onRetry={loadList}
                    isFiltered={filtering}
                    emptyTitle={q.questionsEmpty}
                    emptyAction={
                        archivedBank ? null : (
                            <Button size="sm" leadingIcon={Plus} onClick={() => router.push(QB_ROUTES.newQuestion(bankId))}>
                                {q.addQuestion}
                            </Button>
                        )
                    }
                    noResultsTitle={q.questionsNoResults(query.q)}
                    noResultsAction={
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setSearchText('');
                                setQuery({ categoryId: '', type: '', difficulty: '', status: 'active', q: '', page: 1 });
                            }}
                        >
                            {q.clearFilters}
                        </Button>
                    }
                    rowMenu={rowMenu}
                    footer={
                        list.status === 'ready' && list.total > 0 ? <Pagination page={query.page} pageSize={PAGE_SIZE} total={list.total} unit={q.unitQuestions} onPageChange={(next) => update({ page: next })} /> : null
                    }
                />
            </div>

            {dialog?.kind === 'category' ? (
                <CategoryDialog
                    bankId={bankId}
                    category={dialog.category}
                    onClose={() => setDialog(null)}
                    onSaved={() => {
                        setDialog(null);
                        fetchBank();
                    }}
                />
            ) : null}
            <ConfirmDialog
                open={dialog?.kind === 'delete-category'}
                tone="danger"
                icon={Trash2}
                title={q.deleteCategoryTitle}
                details={
                    dialog?.kind === 'delete-category' && dialog.category
                        ? [
                              { label: q.categoryName, value: dialog.category.name },
                              { label: q.detailQuestions, value: q.count(dialog.category.questionCount || 0) },
                          ]
                        : []
                }
                warning={q.deleteCategoryWarn}
                warningTone="danger"
                confirmLabel={q.deleteCategoryTitle}
                cancelLabel={q.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => removeCategory(dialog?.category)}
            />
            <ConfirmDialog
                open={dialog?.kind === 'archive-question'}
                tone="danger"
                icon={Archive}
                title={q.archiveQuestionTitle}
                details={dialog?.kind === 'archive-question' && dialog.row ? [{ label: q.colStem, value: dialog.row.stem.slice(0, 120) }] : []}
                warning={q.archiveQuestionWarn}
                confirmLabel={q.archiveQuestion}
                cancelLabel={q.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => setArchived(dialog?.row, true)}
            />
        </AdminShell>
    );
}
