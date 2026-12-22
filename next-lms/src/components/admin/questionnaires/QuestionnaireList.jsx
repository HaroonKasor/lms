'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BarChart3, Copy, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Pagination, Select, Switch, buttonClasses, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { PAGE_SIZE, ROUTES, deleteQuestionnaire, duplicateQuestionnaire, listQuestionnaires, patchQuestionnaire } from './api';
import { q } from './strings';


/**
 * L-C1 list (Figma 264:3215), row menu L-C1c (377:36008), delete L-C4
 * (377:36325), states L-C1b (370:33296). Search, status and paging are done by
 * the API (q needs 2+ characters).
 */
export default function QuestionnaireList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [query, setQuery] = useState({ q: '', status: '', page: 1 });
    const [searchText, setSearchText] = useState('');
    const [state, setState] = useState({ status: 'loading', items: [], total: 0, error: null });
    const [dialog, setDialog] = useState(null); // { kind: 'delete', item }
    const [busyIds, setBusyIds] = useState(() => new Set());
    const seq = useRef(0);

    const fetchList = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return listQuestionnaires(query).then((result) => {
            if (mine !== seq.current) return;
            if (check(result)) {
                setState({ status: 'error', items: [], total: 0, error: null });
                return;
            }
            if (result.ok && Array.isArray(result.data?.items)) setState({ status: 'ready', items: result.data.items, total: Number(result.data.total) || 0, error: null });
            else setState({ status: 'error', items: [], total: 0, error: result.error?.message || null });
        });
    }, [query, check]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    const load = () => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    };

    // Debounced search; one character is not sent (the API needs 2+), so it is not a filter yet.
    useEffect(() => {
        const text = searchText.trim();
        const effective = text.length >= 2 ? text.slice(0, 100) : '';
        if (effective === query.q) return undefined;
        const timer = setTimeout(() => setQuery((prev) => ({ ...prev, q: effective, page: 1 })), 300);
        return () => clearTimeout(timer);
    }, [searchText, query.q]);

    const filtered = Boolean(query.q || query.status);
    const clear = () => {
        setSearchText('');
        setQuery({ q: '', status: '', page: 1 });
    };

    async function toggle(item, enabled) {
        setBusyIds((prev) => new Set(prev).add(item.id));
        setState((prev) => ({ ...prev, items: prev.items.map((row) => (row.id === item.id ? { ...row, enabled } : row)) }));
        const result = await patchQuestionnaire(item.id, { enabled });
        setBusyIds((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
        });
        if (check(result)) return;
        if (!result.ok) {
            setState((prev) => ({ ...prev, items: prev.items.map((row) => (row.id === item.id ? { ...row, enabled: !enabled } : row)) }));
            toast.error(result.error?.message || q.failed);
            return;
        }
        toast.success(enabled ? q.enabledOn : q.enabledOff);
    }

    async function duplicate(item) {
        const result = await duplicateQuestionnaire(item.id);
        if (check(result)) return;
        if (!result.ok) {
            toast.error(result.error?.message || q.failed);
            return;
        }
        toast.success(q.duplicated);
        load();
    }

    async function runDelete(current) {
        const item = current?.item;
        if (!item) return;
        const result = await deleteQuestionnaire(item.id);
        if (check(result)) {
            setDialog(null);
            return;
        }
        if (!result.ok) {
            toast.error(result.error?.message || q.failed);
            if (result.status === 404) {
                setDialog(null);
                load();
            }
            return;
        }
        toast.success(q.deleted);
        setDialog(null);
        load();
    }

    const columns = [
        {
            key: 'title',
            header: q.colTitle,
            role: 'primary',
            width: '40%',
            cell: (row) => (
                <Link href={ROUTES.edit(row.id)} className="block truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                    {row.title}
                </Link>
            ),
        },
        { key: 'questions', header: q.colQuestions, width: '12%', cell: (row) => <span className="text-body text-ink tabular-nums">{q.questions(row.questionCount || 0)}</span> },
        { key: 'courses', header: q.colCourses, width: '15%', cell: (row) => <span className="text-body text-ink tabular-nums">{q.courses(row.courseCount || 0)}</span> },
        { key: 'responses', header: q.colResponses, width: '13%', cell: (row) => <span className="text-body text-ink tabular-nums">{q.people(row.responseCount || 0)}</span> },
        {
            key: 'enabled',
            header: q.colEnabled,
            role: 'status',
            width: '14%',
            cell: (row) => <Switch aria-label={q.toggleLabel(row.title)} checked={Boolean(row.enabled)} disabled={busyIds.has(row.id)} onCheckedChange={(next) => toggle(row, next)} />,
        },
    ];

    const rowMenu = (row) => [
        { label: q.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
        { label: q.menuResults, icon: BarChart3, onSelect: () => router.push(ROUTES.results(row.id)) },
        { label: q.menuDuplicate, icon: Copy, onSelect: () => duplicate(row) },
        { type: 'separator' },
        { label: q.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => setDialog({ kind: 'delete', item: row }) },
    ];

    const one = dialog?.item;
    const statusOptions = [
        { value: '', label: q.filterAll },
        { value: 'enabled', label: q.statusEnabled },
        { value: 'disabled', label: q.statusDisabled },
    ];

    return (
        <AdminShell
            user={user}
            title={q.pageTitle}
            actions={
                <Link href={ROUTES.create} className={buttonClasses({ variant: 'primary' })}>
                    <Plus aria-hidden="true" size={18} />
                    {q.create}
                </Link>
            }
        >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="w-full sm:w-[360px]">
                    <Input type="search" leadingIcon={Search} aria-label={q.searchLabel} placeholder={q.searchPlaceholder} value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                </div>
                <div className="sm:w-auto sm:min-w-[160px]">
                    <Select aria-label={q.filterStatus} prefix={q.filterStatus} options={statusOptions} value={query.status} onChange={(status) => setQuery((prev) => ({ ...prev, status, page: 1 }))} />
                </div>
                <p className="m-0 text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                    {searchText.trim().length === 1 ? q.searchTooShort : state.status === 'ready' ? q.count(state.total) : ' '}
                </p>
            </div>

            <DataTable
                label={q.tableLabel}
                columns={columns}
                rows={state.items}
                rowLabel={(row) => row.title}
                status={state.status}
                errorTitle={q.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtered}
                emptyTitle={q.emptyTitle}
                emptyAction={
                    <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                        <Plus aria-hidden="true" size={16} />
                        {q.create}
                    </Link>
                }
                noResultsTitle={q.noResults(query.q)}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clear}>
                        {q.clearFilters}
                    </Button>
                }
                rowMenu={rowMenu}
                footer={
                    state.status === 'ready' && state.total > 0 ? (
                        <Pagination page={query.page} pageSize={PAGE_SIZE} total={state.total} unit={q.unit} onPageChange={(page) => setQuery((prev) => ({ ...prev, page }))} />
                    ) : null
                }
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                size="md"
                title={q.deleteTitle}
                details={one ? [
                    { label: q.deleteName, value: one.title },
                    { label: q.deleteCourses, value: q.courses(one.courseCount || 0) },
                    { label: q.deleteResponses, value: q.people(one.responseCount || 0) },
                ] : []}
                warning={q.deleteWarning}
                warningTone="danger"
                confirmLabel={q.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runDelete(dialog)}
            />
            {session.dialog}
        </AdminShell>
    );
}
