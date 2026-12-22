'use client';

import { useCallback, useEffect, useState } from 'react';
import { Clock, Copy, Link2, RotateCcw } from 'lucide-react';
import { Button, ConfirmDialog, ErrorState, QRCode, Skeleton, StatusPill, useToast } from '@/components/ui';
import { FormCard } from '@/components/admin/common/FormCard';
import { mintQr } from './api';
import { qrExpiry } from './model';
import { r } from './strings';

/**
 * "ลิงก์ลงทะเบียน" card (Figma L-B4.1, right): a signed, expiring link to the
 * read-only confirm page and its QR code (PNG download). Opening the page
 * shows the round's current link; only "สร้างใหม่", after a confirm, makes a
 * new one, and every older link and QR code stops working.
 */
export default function QrPanel({ courseId, roundId, roundCode, roundLabel }) {
    const toast = useToast();
    const [state, setState] = useState({ status: 'loading', url: '', expires: null, error: null });
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(false);

    const apply = useCallback((res) => {
        if (res.ok && res.data?.url) {
            const url = res.data.url.startsWith('/') ? `${window.location.origin}${res.data.url}` : res.data.url;
            setState({ status: 'ready', url, expires: qrExpiry(res.data.expiresInSeconds), error: null });
        } else {
            setState({ status: 'error', url: '', expires: null, error: res.error?.message || null });
        }
    }, []);
    const mint = useCallback(() => mintQr(courseId, roundId).then(apply), [courseId, roundId, apply]);
    useEffect(() => {
        mint();
    }, [mint]);

    async function regenerate() {
        if (busy) return;
        setBusy(true);
        const res = await mintQr(courseId, roundId, { regenerate: true });
        setBusy(false);
        setConfirm(false);
        if (res.ok) {
            apply(res);
            toast.success(r.qrNewDone);
        } else toast.error(res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : r.failed);
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(state.url);
            toast.success(r.qrCopied);
        } catch {
            toast.error(r.qrCopyFailed);
        }
    }

    return (
        <FormCard title={r.qrTitle} className="xl:sticky xl:top-[88px]">
            {state.status === 'loading' ? (
                <div aria-busy="true" className="flex flex-col gap-3">
                    <Skeleton height={220} className="w-full" rounded="rounded-panel" />
                    <Skeleton height={40} className="w-full" rounded="rounded-control" />
                </div>
            ) : state.status === 'error' ? (
                <ErrorState
                    title={r.qrError}
                    message={state.error}
                    onRetry={() => {
                        setState({ status: 'loading', url: '', expires: null, error: null });
                        mint();
                    }}
                    retryLabel={r.retry}
                />
            ) : (
                <>
                    <div className="flex justify-center py-1">
                        <QRCode value={state.url} size={184} label={r.qrLabel} downloadName={`qr-${String(roundCode || roundId).replace(/[^\w-]+/g, '_')}.png`} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-body-sm text-ink">
                        <Clock aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                        <span>{r.qrExpires(state.expires.when)}</span>
                        <StatusPill tone="info" icon={Clock}>
                            {r.qrLeft(state.expires.days, state.expires.hours)}
                        </StatusPill>
                    </div>
                    <label className="flex min-h-10 items-center gap-2 rounded-field border border-line-input bg-subtle px-4">
                        <Link2 aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                        <span className="sr-only">{r.qrLink}</span>
                        <input readOnly value={state.url} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 border-0 bg-transparent font-code text-body-sm text-ink outline-none" />
                    </label>
                    <div className="flex flex-wrap gap-2">
                        <Button leadingIcon={Copy} onClick={copy}>
                            {r.qrCopy}
                        </Button>
                        <Button variant="secondary" leadingIcon={RotateCcw} onClick={() => setConfirm(true)}>
                            {r.qrNew}
                        </Button>
                    </div>
                </>
            )}
            <ConfirmDialog
                open={confirm}
                tone="danger"
                icon={RotateCcw}
                title={r.qrNewTitle}
                details={roundLabel ? [{ label: r.qrRound, value: roundLabel }] : []}
                warning={r.qrNewWarn}
                warningTone="danger"
                confirmLabel={r.qrNewConfirm}
                loading={busy}
                onCancel={() => !busy && setConfirm(false)}
                onConfirm={regenerate}
            />
        </FormCard>
    );
}
