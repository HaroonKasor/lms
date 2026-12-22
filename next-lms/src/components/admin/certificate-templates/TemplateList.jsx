'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, StatusPill, buttonClasses, formatThaiDate, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, deleteTemplate, listTemplates, updateTemplate } from './api';
import PreviewDialog from './PreviewDialog';
import { c } from './strings';

/**
 * L-D1 list (Figma 267:11253), row menu L-D1c (377:36446), delete L-D3
 * (377:36750), states L-D1b (370:33985). Columns follow what the API has:
 * numbering format, course count and an on/off switch are not stored (reported).
 */
export default function TemplateList({ user }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const [state, setState] = useState({ status: 'loading', items: [], error: null });
    const [q, setQ] = useState('');
    const [dialog, setDialog] = useState(null); // { kind: 'delete' | 'preview', item }
    const seq = useRef(0);

    const fetchList = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return listTemplates().then((result) => {
            if (mine !== seq.current) return;
            if (check(result)) {
                setState({ status: 'error', items: [], error: null });
                return;
            }
            if (result.ok && Array.isArray(result.data?.items)) setState({ status: 'ready', items: result.data.items, error: null });
            else setState({ status: 'error', items: [], error: result.error?.message || null });
        });
    }, [check]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    const load = () => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    };

    const rows = useMemo(() => {
        const text = q.trim().toLocaleLowerCase('th');
        const list = text ? state.items.filter((t) => [t.name, t.signerName, t.signerTitle].filter(Boolean).join(' ').toLocaleLowerCase('th').includes(text)) : state.items;
        return [...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || Number(a.id) - Number(b.id));
    }, [state.items, q]);

    async function makeDefault(item) {
        const result = await updateTemplate(item.id, { isDefault: true });
        if (check(result)) return;
        if (!result.ok) {
            toast.error(result.error?.message || c.failed);
            return;
        }
        toast.success(c.madeDefault);
        load();
    }

    async function runDelete(current) {
        const item = current?.item;
        if (!item) return;
        const result = await deleteTemplate(item.id);
        if (check(result)) {
            setDialog(null);
            return;
        }
        if (!result.ok) {
            toast.error(result.error?.code === 'DEFAULT_TEMPLATE' ? c.defaultLocked : result.error?.message || c.failed);
            setDialog(null);
            load();
            return;
        }
        toast.success(c.deleted);
        setDialog(null);
        load();
    }

    const columns = [
        {
            key: 'name',
            header: c.colName,
            role: 'primary',
            width: '38%',
            cell: (row) => (
                <Link href={ROUTES.edit(row.id)} className="block truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                    {row.name}
                </Link>
            ),
        },
        {
            key: 'signer',
            header: c.colSigner,
            width: '28%',
            cell: (row) => (
                <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body text-ink">{row.signerName || '—'}</span>
                    {row.signerTitle ? <span className="truncate text-caption text-ink-3">{row.signerTitle}</span> : null}
                </div>
            ),
        },
        { key: 'default', header: c.colDefault, role: 'status', width: '16%', cell: (row) => (row.isDefault ? <StatusPill tone="info" icon={Star}>{c.isDefault}</StatusPill> : <span className="text-ink-3">—</span>) },
        { key: 'updated', header: c.colUpdated, width: '18%', cell: (row) => <span className="text-body text-ink-2 tabular-nums">{formatThaiDate(row.updatedAt)}</span> },
    ];

    const rowMenu = (row) => [
        { label: c.menuEdit, icon: Pencil, onSelect: () => router.push(ROUTES.edit(row.id)) },
        { label: c.menuPreview, icon: FileText, onSelect: () => setDialog({ kind: 'preview', item: row }) },
        { label: c.menuDefault, icon: Star, disabled: row.isDefault, onSelect: () => makeDefault(row) },
        { type: 'separator' },
        { label: c.menuDelete, icon: Trash2, tone: 'danger', disabled: row.isDefault, reason: row.isDefault ? c.defaultLocked : undefined, onSelect: () => setDialog({ kind: 'delete', item: row }) },
    ];

    const one = dialog?.item;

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
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="w-full sm:w-[360px]">
                    <Input type="search" leadingIcon={Search} aria-label={c.searchLabel} placeholder={c.searchPlaceholder} value={q} maxLength={100} onChange={(event) => setQ(event.target.value)} />
                </div>
                <p className="m-0 text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                    {state.status === 'ready' ? c.count(rows.length) : ' '}
                </p>
            </div>

            <DataTable
                label={c.tableLabel}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.name}
                status={state.status}
                errorTitle={c.loadError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={Boolean(q.trim())}
                emptyTitle={c.emptyTitle}
                emptyAction={
                    <Link href={ROUTES.create} className={buttonClasses({ size: 'sm' })}>
                        <Plus aria-hidden="true" size={16} />
                        {c.create}
                    </Link>
                }
                noResultsTitle={c.noResults(q.trim())}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={() => setQ('')}>
                        {c.clearSearch}
                    </Button>
                }
                rowMenu={rowMenu}
            />

            <ConfirmDialog
                open={dialog?.kind === 'delete'}
                tone="danger"
                size="md"
                title={c.deleteTitle}
                details={one ? [
                    { label: c.deleteName, value: one.name },
                    { label: c.deleteSigner, value: one.signerName || '—' },
                ] : []}
                warning={c.deleteWarning}
                warningTone="danger"
                confirmLabel={c.deleteConfirm}
                onCancel={() => setDialog(null)}
                onConfirm={() => runDelete(dialog)}
            />
            <PreviewDialog template={dialog?.kind === 'preview' ? one : null} onClose={() => setDialog(null)} onUnauthorized={() => check({ ok: false, status: 401 })} />
            {session.dialog}
        </AdminShell>
    );
}
