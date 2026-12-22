'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, RotateCw } from 'lucide-react';
import { Button, Skeleton, cx } from '@/components/ui';
import { d } from './strings';

/**
 * Loads one widget: { status: loading | ready | error, data, error, reload }.
 * `fetcher` returns an apiFetch result promise; it runs again when `key` changes.
 * `check` (useSessionGuard) turns a 401 into the session dialog.
 */
export function useWidget(fetcher, { check, key = '' } = {}) {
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

/** Card with a 56px header (Figma "Card header"): title left, extra right. */
export function Card({ title, extra, footer, children, className, titleId }) {
    return (
        <section aria-labelledby={titleId} className={cx('flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs', className)}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line-subtle px-5 py-3">
                <h2 id={titleId} className="m-0 text-body-lg font-semibold text-ink">
                    {title}
                </h2>
                {extra}
            </div>
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
            {footer ? <div className="border-t border-line-subtle px-5 py-3">{footer}</div> : null}
        </section>
    );
}

/** D0.2 error banner inside a card: red box, the reason, and retry. */
export function CardError({ message, onRetry }) {
    return (
        <div className="flex flex-1 items-center justify-center p-5">
            <div role="alert" className="flex w-full max-w-[480px] flex-wrap items-center gap-3 rounded-control border border-danger-line bg-danger-soft px-4 py-3">
                <CircleAlert aria-hidden="true" size={20} className="shrink-0 text-danger" />
                <p className="m-0 min-w-0 flex-1 text-body text-danger-ink">{message}</p>
                <Button size="sm" variant="secondary" leadingIcon={RotateCw} onClick={onRetry}>
                    {d.retry}
                </Button>
            </div>
        </div>
    );
}

export function CardEmpty({ children }) {
    return <p className="m-0 flex flex-1 items-center justify-center px-5 py-10 text-center text-body text-ink-2">{children}</p>;
}

/** Skeleton list rows (avatar circle optional), the loading state of the list cards. */
export function SkeletonRows({ rows = 5, avatar = false, tall = false }) {
    return (
        <ul aria-hidden="true" className="m-0 list-none p-0">
            {Array.from({ length: rows }, (_, i) => (
                <li key={i} className={cx('flex items-center gap-3 border-b border-line-subtle px-5 last:border-b-0', tall ? 'h-16' : 'h-14')}>
                    {avatar ? <Skeleton width={32} height={32} className="shrink-0 rounded-pill" /> : null}
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <Skeleton width={`${55 + ((i * 13) % 30)}%`} height={12} />
                        {tall ? <Skeleton width="40%" height={10} /> : null}
                    </div>
                </li>
            ))}
        </ul>
    );
}

/** KPI tile (Figma "KPI · …"): label, value, optional note / link. Value is a skeleton while loading. */
export function KpiTile({ label, value, loading, error, note, link, labelIcon }) {
    return (
        <div className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-elev-xs max-sm:p-4">
            <p className="m-0 flex items-center justify-between gap-2 text-body-sm text-ink-2">
                <span>{label}</span>
                {labelIcon}
            </p>
            {loading ? (
                <Skeleton width={96} height={32} />
            ) : error ? (
                <p className="m-0 text-body-sm text-ink-3">{d.loadError}</p>
            ) : (
                <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
                    <span className="text-h2 text-ink tabular-nums sm:text-[2rem] sm:font-semibold sm:leading-[2.625rem]">{value}</span>
                    {note}
                </p>
            )}
            {link}
        </div>
    );
}
