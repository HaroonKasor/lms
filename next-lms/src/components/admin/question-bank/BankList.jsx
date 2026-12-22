'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, ArchiveRestore, FolderOpen, Pencil, Plus, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Field, Input, Modal, Pagination, Select, Textarea, useToast } from '@/components/ui';
import { QB_ROUTES, createBank, listBanks, updateBank } from './api';
import { qbErrorText } from './model';
import { BankStatusPill, QbTabs, shortDate } from './parts';
import { q } from './strings';

const PAGE_SIZE = 20;
const STATUSES = ['active', 'archived', 'all'];

function BankDialog({ bank, onClose, onSaved }) {
    const toast = useToast();
    const [title, setTitle] = useState(bank?.title || '');
    const [description, setDescription] = useState(bank?.description || '');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const ref = useRef(null);

    const submit = async (event) => {
        event.preventDefault();
        if (busy) return;
        const name = title.trim();
        if (!name || name.length > 200) {
            setError(q.setErr.title.replace('255', '200'));
            ref.current?.focus();
            return;
        }
        setBusy(true);
        const body = { title: name, description: description.trim() || null };
        const res = bank ? await updateBank(bank.id, body) : await createBank(body);
        setBusy(false);
        if (!res.ok) {
            if (res.error?.field === 'title') setError(qbErrorText(res));
            else toast.error(qbErrorText(res));
            return;
        }
        toast.success(bank ? q.bankSaved : q.bankCreated);
        onSaved(res.data?.bank);
    };

    return (
        <Modal
            open
            onClose={() => !busy && onClose()}
            dismissible={!busy}
            title={bank ? q.editBank : q.addBank}
            size="sm"
            initialFocusRef={ref}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={busy}>
                        {q.cancel}
                    </Button>
                    <Button type="submit" form="qb-bank-form" loading={busy}>
                        {bank ? q.save : q.addBank}
                    </Button>
                </>
            }
        >
            <form id="qb-bank-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
                <Field label={q.bankTitle} required error={error}>
                    <Input
                        ref={ref}
                        value={title}
                        maxLength={200}
                        onChange={(e) => {
                            setTitle(e.target.value);
                            setError(null);
                        }}
                    />
                </Field>
                <Field label={q.bankDescription}>
                    <Textarea rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
                </Field>
            </form>
        </Modal>
    );
}

/**
 * คลังข้อสอบ — the bank list. Admins see every bank; instructors only the
 * banks they created (the API scopes it). Status, search and paging all run
 * on the server and live in the URL.
 */
export default function BankList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const [status, setStatus] = useState(() => (STATUSES.includes(params.get('status')) ? params.get('status') : 'active'));
    const [searchText, setSearchText] = useState(() => String(params.get('q') || '').slice(0, 100));
    const [term, setTerm] = useState(() => String(params.get('q') || '').trim().slice(0, 100));
    const [page, setPage] = useState(() => {
        const n = Number.parseInt(params.get('page') || '1', 10);
        return Number.isSafeInteger(n) && n > 0 ? n : 1;
    });
    const [state, setState] = useState({ status: 'loading', rows: [], total: 0, error: null });
    const [dialog, setDialog] = useState(null); // { kind: 'form', bank } | { kind: 'archive', bank }
    const seq = useRef(0);

    const apply = useCallback((id, res) => {
        if (id !== seq.current) return;
        if (res.ok && Array.isArray(res.data?.items)) setState({ status: 'ready', rows: res.data.items, total: Number(res.data.total || 0), error: null });
        else setState({ status: 'error', rows: [], total: 0, error: res.error?.message || null });
    }, []);
    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return listBanks(status, { q: term, page, pageSize: PAGE_SIZE }).then((res) => {
            const total = Number(res.data?.total || 0);
            // Past the last page (e.g. its only row was archived): step back instead of showing nothing.
            if (id === seq.current && res.ok && total > 0 && page > 1 && !res.data?.items?.length) return setPage(Math.ceil(total / PAGE_SIZE));
            return apply(id, res);
        });
    }, [status, term, page, apply]);
    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    }, [fetchAll]);
    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        const p = new URLSearchParams();
        if (status !== 'active') p.set('status', status);
        if (term) p.set('q', term);
        if (page > 1) p.set('page', String(page));
        const next = `${QB_ROUTES.banks}${p.toString() ? `?${p}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [status, term, page]);
    useEffect(() => {
        const next = searchText.trim().slice(0, 100);
        if (next === term) return undefined;
        const timer = setTimeout(() => {
            setTerm(next);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchText, term]);

    const rows = state.rows;
    const filtering = Boolean(term || status !== 'active');
    const clearFilters = () => {
        setSearchText('');
        setTerm('');
        setStatus('active');
        setPage(1);
    };

    const setArchived = async (bank, archived) => {
        const res = await updateBank(bank.id, { status: archived ? 'archived' : 'active' });
        setDialog(null);
        if (!res.ok) {
            toast.error(qbErrorText(res));
            return;
        }
        toast.success(archived ? q.archived : q.restored);
        load();
    };

    const columns = [
        {
            key: 'title',
            header: q.colBank,
            role: 'primary',
            width: '40%',
            cell: (row) => (
                <span className="flex min-w-0 flex-col">
                    <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.title}</span>
                    {row.description ? <span className="truncate text-body-sm text-ink-3">{row.description}</span> : null}
                </span>
            ),
        },
        { key: 'questions', header: q.colQuestions, width: '14%', align: 'end', cell: (row) => Number(row.questionCount || 0).toLocaleString('th-TH') },
        { key: 'categories', header: q.colCategories, width: '12%', align: 'end', cell: (row) => Number(row.categoryCount || 0).toLocaleString('th-TH') },
        { key: 'status', header: q.colStatus, role: 'status', width: '14%', cell: (row) => <BankStatusPill value={row.status} /> },
        { key: 'updated', header: q.colUpdated, width: '16%', cell: (row) => shortDate(row.updatedAt) },
    ];

    const rowMenu = (row) => [
        { label: q.open, icon: FolderOpen, onSelect: () => router.push(QB_ROUTES.bank(row.id)) },
        { label: q.edit, icon: Pencil, onSelect: () => setDialog({ kind: 'form', bank: row }) },
        { type: 'separator' },
        row.status === 'archived'
            ? { label: q.restore, icon: ArchiveRestore, onSelect: () => setArchived(row, false) }
            : { label: q.archive, icon: Archive, tone: 'danger', onSelect: () => setDialog({ kind: 'archive', bank: row }) },
    ];

    const addButton = (size) => (
        <Button size={size} leadingIcon={Plus} onClick={() => setDialog({ kind: 'form', bank: null })}>
            {q.addBank}
        </Button>
    );
    const archiving = dialog?.kind === 'archive' ? dialog.bank : null;

    return (
        <AdminShell user={user} title={q.title} activeHref={QB_ROUTES.banks} actions={addButton()}>
            <QbTabs current="banks" />
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={q.banksSearch}
                                placeholder={q.banksSearch}
                                value={searchText}
                                maxLength={100}
                                onChange={(e) => setSearchText(e.target.value)}
                            />
                        </div>
                        <div className="min-w-0 sm:min-w-[160px]">
                            <Select
                                aria-label={q.colStatus}
                                prefix={q.filterStatus}
                                options={STATUSES.map((s) => ({ value: s, label: q.status[s] }))}
                                value={status}
                                onChange={(v) => {
                                    setStatus(v);
                                    setPage(1);
                                }}
                            />
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="sm:ml-auto"
                            disabled={!filtering}
                            onClick={clearFilters}
                        >
                            {q.clearFilters}
                        </Button>
                    </>
                }
                label={q.banksTable}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.title}
                onRowClick={(row) => router.push(QB_ROUTES.bank(row.id))}
                status={state.status}
                errorTitle={q.banksError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={q.banksEmpty}
                emptyAction={addButton('sm')}
                noResultsTitle={q.banksNoResults(term)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clearFilters}>
                        {q.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                skeletonRows={4}
                footer={state.status === 'ready' && state.total > 0 ? <Pagination page={page} pageSize={PAGE_SIZE} total={state.total} unit={q.unitBanks} onPageChange={setPage} /> : null}
            />

            {dialog?.kind === 'form' ? (
                <BankDialog
                    bank={dialog.bank}
                    onClose={() => setDialog(null)}
                    onSaved={(bank) => {
                        setDialog(null);
                        if (!dialog.bank && bank?.id) router.push(QB_ROUTES.bank(bank.id));
                        else load();
                    }}
                />
            ) : null}

            <ConfirmDialog
                open={Boolean(archiving)}
                tone="danger"
                icon={Archive}
                title={q.archiveTitle}
                details={
                    archiving
                        ? [
                              { label: q.detailBank, value: archiving.title },
                              { label: q.detailQuestions, value: q.count(archiving.questionCount || 0) },
                          ]
                        : []
                }
                warning={q.archiveWarn}
                confirmLabel={q.archive}
                cancelLabel={q.cancel}
                onCancel={() => setDialog(null)}
                onConfirm={() => setArchived(archiving, true)}
            />
        </AdminShell>
    );
}
