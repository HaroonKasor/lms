'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, Download } from 'lucide-react';
import { Button, Modal, cx, useToast } from '@/components/ui';
import { downloadCsv } from './api';
import { r } from './strings';

/** Thai text for a failed export (413 cap, 429 rate limit, anything else). */
export function exportError(result) {
    if (result?.status === 413 || result?.code === 'REPORT_EXPORT_LIMIT') return r.exportLimit;
    if (result?.status === 429 || /RATE_LIMIT/.test(String(result?.code || ''))) return r.exportRate;
    return r.exportFailed;
}

/**
 * Query state mirrored into the address bar (shareable, survives Back).
 * `parse(params)` turns URLSearchParams into the query, `serialize(query)`
 * back into a plain object; default values are left out of the URL.
 */
export function useUrlQuery(initial, serialize) {
    const [query, setQuery] = useState(initial);
    useEffect(() => {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(serialize(query))) if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
        const next = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query, serialize]);
    const update = useCallback((patch) => {
        setQuery((prev) => ({ ...prev, ...patch, ...('page' in patch ? {} : { page: 1 }) }));
    }, []);
    return [query, update, setQuery];
}

/**
 * Server-paged list: { status, data, error, reload }. `fetcher` runs when
 * `key` changes; `check` (useSessionGuard) turns a 401 into the session dialog.
 */
export function useServerData(fetcher, { key, check }) {
    const [state, setState] = useState({ status: 'loading', data: null, error: null });
    const seq = useRef(0);
    const run = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.resolve(fetcher()).then((result) => {
            if (mine !== seq.current) return;
            if (check?.(result)) {
                setState({ status: 'error', data: null, error: null });
                return;
            }
            if (result?.ok) setState({ status: 'ready', data: result.data, error: null });
            else setState({ status: 'error', data: null, error: result?.error?.message || null });
        });
        // `fetcher` is a fresh closure each render; `key` says when it asks for something new.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, check]);
    useEffect(() => {
        run();
    }, [run]);
    const reload = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        run();
    }, [run]);
    return { ...state, reload };
}

/** Filter card (Figma "Filter card"): search + selects + period, "ล้างตัวกรอง" at the end. */
export function FilterBar({ children, onClear, canClear }) {
    return (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-elev-xs xl:flex-row xl:flex-wrap xl:items-center">
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 xl:flex xl:flex-wrap xl:items-center">{children}</div>
            <Button variant="ghost" size="sm" className="self-end xl:self-auto" onClick={onClear} disabled={!canClear}>
                {r.clearFilters}
            </Button>
        </div>
    );
}

/** Stat strip (Figma "Summary"): label over a big number, divided cells. */
export function StatStrip({ items, loading, label }) {
    return (
        <dl aria-label={label} className="m-0 grid grid-cols-2 overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
            {items.map((item) => (
                <div key={item.label} className="flex min-w-0 flex-col gap-1 border-line-subtle px-5 py-4 max-lg:border-b lg:border-r lg:last:border-r-0">
                    <dt className="flex items-center gap-1.5 text-body-sm text-ink-2">
                        {item.dot ? <span aria-hidden="true" className={cx('inline-block size-2 rounded-pill', item.dot)} /> : null}
                        {item.label}
                    </dt>
                    <dd className={cx('m-0 text-h3 tabular-nums', item.tone === 'danger' ? 'text-danger-ink' : 'text-ink')}>
                        {loading ? <span className="inline-block h-7 w-16 animate-pulse rounded-tag bg-muted align-middle motion-reduce:animate-none" /> : item.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

/**
 * "ส่งออก CSV" (Figma S1.1 / S1.3): downloads through the export URL; a cap
 * or rate refusal opens the S1.3 dialog with the reason in Thai.
 */
export function ExportButton({ url, filename, check, onAdjust, variant = 'secondary' }) {
    const toast = useToast();
    const [pending, setPending] = useState(false);
    const [failure, setFailure] = useState('');
    const lock = useRef(false);
    const run = async () => {
        if (lock.current) return;
        lock.current = true;
        setPending(true);
        try {
            const result = await downloadCsv(url, filename);
            if (result.status === 401) {
                check?.({ ok: false, status: 401 });
                return;
            }
            if (!result.ok) {
                setFailure(exportError(result));
                return;
            }
            toast.success(r.exported);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };
    return (
        <>
            <Button variant={variant} leadingIcon={Download} loading={pending} onClick={run}>
                {pending ? r.exporting : r.exportCsv}
            </Button>
            <Modal
                open={Boolean(failure)}
                onClose={() => setFailure('')}
                title={r.exportFailTitle}
                tone="danger"
                icon={CircleAlert}
                size="sm"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setFailure('')}>
                            {r.close}
                        </Button>
                        {onAdjust ? (
                            <Button
                                onClick={() => {
                                    setFailure('');
                                    onAdjust();
                                }}
                            >
                                {r.adjustFilters}
                            </Button>
                        ) : null}
                    </>
                }
            >
                <div role="alert" className="flex items-start gap-2.5 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                    <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{failure}</p>
                </div>
            </Modal>
        </>
    );
}

const DATE_TIME = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
const DATE_TIME_SEC = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });

/** "29 ต.ค. 09:20" (Bangkok); "" for nothing. */
export function dateTime(value, { seconds = false } = {}) {
    const at = value ? new Date(value) : null;
    if (!at || Number.isNaN(at.getTime())) return '';
    return (seconds ? DATE_TIME_SEC : DATE_TIME).format(at);
}

export const pct = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);
export const fmt = (n) => (Number(n) || 0).toLocaleString('th-TH');
