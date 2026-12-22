'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CircleAlert, Pencil, RotateCcw, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Input, Modal, Pagination, Select, useToast } from '@/components/ui';
import { THAI_MONTHS_SHORT } from '@/components/ui/format';
import { runSequential } from '@/components/admin/courses/api';
import { MEDIA_ROUTES, listTranscripts, retryTranscript } from '../api';
import { TranscriptPill, TypeTag } from '../common';
import { mediaErrorText } from '../model';
import { m } from '../strings';

const PAGE_SIZE = 20;
const STATUSES = ['QUEUED', 'PROCESSING', 'DONE', 'FAILED'];
const POLL_MS = 15000;

export const canRetry = (row) => row?.status === 'FAILED' && Number(row.attempts) < 3;
export const canEdit = (row) => row?.status !== 'PROCESSING';

/** "14:05" today, otherwise "27 ต.ค. 11:20". */
export function updatedText(value, now = new Date()) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '—';
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay ? time : `${date.getDate()} ${THAI_MONTHS_SHORT[date.getMonth()]} ${time}`;
}

export function filterTranscripts(rows, { q, status, language }) {
    const needle = q.trim().toLocaleLowerCase('th');
    return rows.filter((row) => {
        if (status && row.status !== status) return false;
        if (language && row.language !== language) return false;
        if (
            needle &&
            !String(row.mediaItem?.title || '')
                .toLocaleLowerCase('th')
                .includes(needle)
        )
            return false;
        return true;
    });
}

const languageLabel = (code) => m.trLanguage[code] || String(code || '—');
const sourceType = (row) => (row.source === 'YOUTUBE' ? 'YOUTUBE' : 'MP4');

/**
 * Transcript queue (Figma MC1 265:4635, failure dialog MC2 265:5906).
 * Status per item with retry for failed ones (the API allows FAILED with
 * fewer than 3 attempts). The provider's error text (lastError) is never
 * shown: people get one coded Thai reason. There is no "start" endpoint —
 * a transcript is queued when an item is created — so that button is absent.
 */
export default function TranscriptQueue({ user }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const [state, setState] = useState({ status: 'loading', rows: [], error: null });
    const [searchText, setSearchText] = useState(() => String(params.get('q') || '').slice(0, 100));
    const [query, setQuery] = useState(() => ({
        q: String(params.get('q') || '').slice(0, 100),
        status: STATUSES.includes(String(params.get('status') || '').toUpperCase()) ? String(params.get('status')).toUpperCase() : '',
        language: /^[a-z]{2}$/.test(String(params.get('language') || '')) ? String(params.get('language')) : '',
        page: 1,
    }));
    const [dialog, setDialog] = useState(null); // { kind: 'failed', row } | { kind: 'retry', ids }
    const [busy, setBusy] = useState(false);
    const seq = useRef(0);

    const apply = useCallback((id, res, silent) => {
        if (id !== seq.current) return;
        if (!res.ok || !Array.isArray(res.data)) {
            // A failed background refresh keeps the rows already on screen.
            if (!silent) setState({ status: 'error', rows: [], error: res.error?.message || null });
            return;
        }
        setState({ status: 'ready', rows: res.data, error: null });
    }, []);

    const fetchList = useCallback(
        (silent = false) => {
            seq.current += 1;
            const id = seq.current;
            return listTranscripts().then((res) => apply(id, res, silent));
        },
        [apply],
    );

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchList();
    }, [fetchList]);

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    // Refresh quietly while something is still queued or running.
    const pending = state.rows.some((row) => row.status === 'QUEUED' || row.status === 'PROCESSING');
    useEffect(() => {
        if (!pending) return undefined;
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') fetchList(true);
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [pending, fetchList]);

    useEffect(() => {
        if (searchText === query.q) return undefined;
        const timer = setTimeout(() => setQuery((prev) => ({ ...prev, q: searchText.trim().slice(0, 100), page: 1 })), 250);
        return () => clearTimeout(timer);
    }, [searchText, query.q]);

    useEffect(() => {
        const p = new URLSearchParams();
        if (query.q) p.set('q', query.q);
        if (query.status) p.set('status', query.status.toLowerCase());
        if (query.language) p.set('language', query.language);
        const next = `${MEDIA_ROUTES.transcripts}${p.toString() ? `?${p}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    const filtered = useMemo(() => filterTranscripts(state.rows, query), [state.rows, query]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const byId = useMemo(() => new Map(state.rows.map((row) => [String(row.id), row])), [state.rows]);
    const languages = useMemo(() => Array.from(new Set(state.rows.map((row) => row.language).filter(Boolean))).sort(), [state.rows]);

    async function retry(ids, after) {
        if (busy) return;
        const targets = ids.map((id) => byId.get(String(id))).filter(canRetry);
        if (!targets.length) return;
        setBusy(true);
        const results = await runSequential(targets, (row) => retryTranscript(row.id));
        setBusy(false);
        const okCount = results.filter((r) => r.result.ok).length;
        const failedResult = results.find((r) => !r.result.ok);
        if (okCount) toast.success(m.trRetried(okCount));
        if (failedResult) toast.error(mediaErrorText(failedResult.result));
        setDialog(null);
        after?.();
        fetchList();
    }

    const columns = [
        {
            key: 'media',
            header: m.trColMedia,
            role: 'primary',
            width: '34%',
            cell: (row) => (
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.mediaItem?.title || '—'}</span>
                    <span className="font-mono text-caption text-ink-3">#{row.mediaItem?.id ?? row.mediaItemId}</span>
                </span>
            ),
        },
        { key: 'source', header: m.trColSource, width: '12%', cell: (row) => <TypeTag type={sourceType(row)} /> },
        { key: 'language', header: m.trColLanguage, width: '9%', cell: (row) => <span className="text-ink-2">{languageLabel(row.language)}</span> },
        {
            key: 'status',
            header: m.trColStatus,
            role: 'status',
            width: '17%',
            cell: (row) => (
                <span className="flex flex-col items-start gap-1">
                    <TranscriptPill status={row.status} />
                    {row.status === 'FAILED' ? <span className="text-caption text-danger-ink">{m.trAttempts(Number(row.attempts) || 0)}</span> : null}
                </span>
            ),
        },
        { key: 'updated', header: m.trColUpdated, width: '12%', cell: (row) => <span className="tabular-nums text-ink-2">{updatedText(row.updatedAt)}</span> },
        {
            key: 'edit',
            header: <span className="sr-only">{m.trEdit}</span>,
            width: '16%',
            align: 'end',
            cell: (row) =>
                canEdit(row) ? (
                    <Button size="sm" variant="secondary" onClick={() => router.push(MEDIA_ROUTES.transcriptEdit(row.id))}>
                        {m.trEdit}
                    </Button>
                ) : (
                    <span className="text-caption text-ink-3">{m.trEditBusy}</span>
                ),
        },
    ];

    const rowMenu = (row) => [
        { label: m.trEdit, icon: Pencil, disabled: !canEdit(row), reason: canEdit(row) ? undefined : m.trEditBusy, onSelect: () => router.push(MEDIA_ROUTES.transcriptEdit(row.id)) },
        ...(row.status === 'FAILED' ? [{ label: m.trViewFailure, icon: CircleAlert, onSelect: () => setDialog({ kind: 'failed', row }) }] : []),
        {
            label: m.trRetry,
            icon: RotateCcw,
            disabled: !canRetry(row),
            reason: canRetry(row) ? undefined : row.status === 'FAILED' ? m.trRetryNotLeft : m.trRetryNone,
            onSelect: () => setDialog({ kind: 'retry', ids: [row.id] }),
        },
    ];

    const bulkActions = [
        {
            key: 'retry',
            label: m.trRetry,
            icon: RotateCcw,
            disabled: (ids) => busy || !ids.some((id) => canRetry(byId.get(String(id)))),
            onClick: (ids, { clear }) => setDialog({ kind: 'retry', ids, clear }),
        },
    ];

    const statusOptions = [{ value: '', label: m.filterAll }, ...STATUSES.map((s) => ({ value: s, label: m.trStatus[s] }))];
    const languageOptions = [{ value: '', label: m.filterAll }, ...languages.map((code) => ({ value: code, label: languageLabel(code) }))];
    const filtering = Boolean(query.q || query.status || query.language);
    const failedRow = dialog?.kind === 'failed' ? dialog.row : null;
    const retryTargets = dialog?.kind === 'retry' ? dialog.ids.map((id) => byId.get(String(id))).filter(canRetry) : [];

    return (
        <AdminShell user={user} title={m.trTitle} activeHref={MEDIA_ROUTES.transcripts}>
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input type="search" leadingIcon={Search} aria-label={m.trSearch} placeholder={m.trSearch} value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:flex">
                            <div className="min-w-0 sm:min-w-[136px]">
                                <Select
                                    aria-label={m.trColLanguage}
                                    prefix={m.filterLanguage}
                                    options={languageOptions}
                                    value={query.language}
                                    onChange={(value) => setQuery((prev) => ({ ...prev, language: value, page: 1 }))}
                                />
                            </div>
                            <div className="min-w-0 sm:min-w-[150px]">
                                <Select aria-label={m.trColStatus} prefix={m.filterStatus} options={statusOptions} value={query.status} onChange={(value) => setQuery((prev) => ({ ...prev, status: value, page: 1 }))} />
                            </div>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="sm:ml-auto"
                            disabled={!filtering}
                            onClick={() => {
                                setSearchText('');
                                setQuery({ q: '', status: '', language: '', page: 1 });
                            }}
                        >
                            {m.clearFilters}
                        </Button>
                    </>
                }
                label={m.trTable}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.mediaItem?.title || `#${row.id}`}
                status={state.status}
                errorTitle={m.trError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={m.trEmpty}
                emptyAction={
                    <Button size="sm" variant="secondary" onClick={() => router.push(MEDIA_ROUTES.library)}>
                        {m.breadcrumbMedia}
                    </Button>
                }
                noResultsTitle={m.trNoResults(query.q)}
                noResultsAction={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            setSearchText('');
                            setQuery({ q: '', status: '', language: '', page: 1 });
                        }}
                    >
                        {m.clearFilters}
                    </Button>
                }
                selectable
                bulkActions={bulkActions}
                resetKey={`${query.q}|${query.status}|${query.language}|${page}`}
                rowMenu={rowMenu}
                skeletonRows={5}
                footer={
                    state.status === 'ready' && filtered.length > 0 ? (
                        <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} unit={m.unit} onPageChange={(next) => setQuery((prev) => ({ ...prev, page: next }))} />
                    ) : null
                }
            />

            <Modal
                open={Boolean(failedRow)}
                onClose={() => setDialog(null)}
                title={m.trFailedTitle}
                tone="danger"
                size="sm"
                icon={CircleAlert}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setDialog(null)}>
                            {m.close}
                        </Button>
                        {failedRow && canRetry(failedRow) ? (
                            <Button leadingIcon={RotateCcw} loading={busy} onClick={() => retry([failedRow.id])}>
                                {m.retry}
                            </Button>
                        ) : null}
                    </>
                }
            >
                {failedRow ? (
                    <div className="flex flex-col gap-4">
                        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-body">
                            <dt className="text-ink-3">{m.trDetailMedia}</dt>
                            <dd className="m-0 min-w-0 break-words font-medium text-ink">{failedRow.mediaItem?.title}</dd>
                            <dt className="text-ink-3">{m.trDetailSource}</dt>
                            <dd className="m-0 font-medium text-ink">{m.trSource[failedRow.source] || '—'}</dd>
                            <dt className="text-ink-3">{m.trDetailLanguage}</dt>
                            <dd className="m-0 font-medium text-ink">{languageLabel(failedRow.language)}</dd>
                            <dt className="text-ink-3">{m.trDetailFailedAt}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{updatedText(failedRow.updatedAt)}</dd>
                            <dt className="text-ink-3">{m.trDetailAttempts}</dt>
                            <dd className="m-0 font-medium text-ink tabular-nums">{m.trFailedAttempts(Number(failedRow.attempts) || 0)}</dd>
                            <dt className="text-ink-3">{m.trDetailReason}</dt>
                            <dd className="m-0 font-medium text-ink">{m.trFailedReason}</dd>
                        </dl>
                        <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                            <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                            <p className="m-0 min-w-0">{canRetry(failedRow) ? m.trFailedNote : m.trRetryNotLeft}</p>
                        </div>
                    </div>
                ) : null}
            </Modal>

            <ConfirmDialog
                open={dialog?.kind === 'retry'}
                icon={RotateCcw}
                title={m.trRetryTitle(retryTargets.length)}
                details={retryTargets.slice(0, 5).map((row) => ({ label: m.trDetailMedia, value: row.mediaItem?.title || `#${row.id}` }))}
                confirmLabel={m.trRetryConfirm(retryTargets.length)}
                cancelLabel={m.cancel}
                loading={busy}
                onCancel={() => setDialog(null)}
                onConfirm={() => retry(dialog?.ids || [], dialog?.clear)}
            />
        </AdminShell>
    );
}
