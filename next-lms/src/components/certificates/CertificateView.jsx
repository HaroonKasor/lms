'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Download, FileX, Link2, Printer, ShieldAlert } from 'lucide-react';
import { Breadcrumb, Button, EmptyState, ErrorState, QRCode, formatThaiDate, useToast } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { cx, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { copyText } from './CertificateTile';
import { downloadCertificatePdf, formatHours, unescapeHtml, verifyUrl } from './certUtils';
import { c } from './strings';

/** render-data → display fields (entities undone once; React escapes on output). */
export function toViewModel(data, code, origin) {
    const verify = typeof data?.verifyUrl === 'string' && /^https?:\/\//i.test(data.verifyUrl) ? data.verifyUrl : verifyUrl(code, origin);
    return {
        code,
        recipient: unescapeHtml(data?.recipient),
        course: unescapeHtml(data?.course),
        date: data?.issuedAt ? formatThaiDate(data.issuedAt, { long: true }) : unescapeHtml(data?.date),
        shortDate: data?.issuedAt ? formatThaiDate(data.issuedAt) : unescapeHtml(data?.date),
        hours: formatHours(data?.hours),
        verifyUrl: verify,
    };
}

/**
 * B5.5 view / download (209:4061). Holder-only data from
 * GET /api/certificates/[code]/render-data. `print` (from ?print=1, the PDF
 * fallback) opens the browser's print dialog once the certificate is drawn.
 */
export default function CertificateView({ code, print = false, fetcher = apiFetch }) {
    const toast = useToast();
    const [state, setState] = useState({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let alive = true;
        fetcher(`/api/certificates/${encodeURIComponent(code)}/render-data`).then((result) => {
            if (!alive) return;
            if (result.ok) setState({ status: 'ready', view: toViewModel(result.data, code, window.location.origin) });
            else if (result.status === 404) setState({ status: 'notFound' });
            else if (result.status === 403) setState({ status: 'forbidden' });
            else if (result.status === 409) setState({ status: 'unavailable', message: result.error?.message && /[฀-๿]/.test(result.error.message) ? result.error.message : null });
            else setState({ status: 'error', message: result.error?.message });
        });
        return () => {
            alive = false;
        };
    }, [code, fetcher, attempt]);

    useEffect(() => {
        if (!print || state.status !== 'ready') return undefined;
        const timer = setTimeout(() => window.print(), 300);
        return () => clearTimeout(timer);
    }, [print, state.status]);

    const copy = async () => {
        if (state.status !== 'ready') return;
        if (await copyText(state.view.verifyUrl)) toast.success(c.linkCopied);
        else toast.error(c.copyFailed);
    };
    const download = async () => {
        setBusy(true);
        const result = await downloadCertificatePdf(code, { openWindow: () => (window.print(), true) });
        setBusy(false);
        if (result.kind === 'fallback') toast.info(result.message);
        else if (result.kind !== 'downloaded') toast.error(result.message);
    };

    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas print:bg-surface">
            <style>{'@media print{header,footer,[data-print-hide]{display:none!important}@page{size:A4 landscape;margin:12mm}}'}</style>
            <div className={cx(CONTAINER, 'flex flex-col gap-5 pb-16 pt-5 sm:pb-[88px]')}>
                <div data-print-hide="">
                    <Breadcrumb size="md" items={[{ href: '/certificates', label: c.back }]} />
                </div>
                {state.status === 'loading' ? (
                    <div role="status" aria-busy="true" aria-label={c.loading} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
                        <Skeleton height={420} rounded="rounded-panel" className="w-full" />
                        <Skeleton height={320} rounded="rounded-panel" className="w-full" />
                    </div>
                ) : state.status === 'error' ? (
                    <ErrorState title={c.viewError} message={state.message} onRetry={() => (setState({ status: 'loading' }), setAttempt((n) => n + 1))} retryLabel={c.retry} />
                ) : state.status !== 'ready' ? (
                    <EmptyState
                        icon={state.status === 'forbidden' ? ShieldAlert : FileX}
                        title={state.status === 'forbidden' ? c.forbidden : state.status === 'unavailable' ? state.message || c.unavailable : c.notFound}
                        className="rounded-panel border border-line bg-surface py-14"
                    />
                ) : (
                    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
                        <figure className="m-0 rounded-panel border border-line bg-surface p-3 sm:p-4 print:border-0 print:p-0">
                            <Paper view={state.view} />
                        </figure>
                        <aside data-print-hide="" aria-labelledby="cert-details" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5">
                            <h2 id="cert-details" className="m-0 text-h4 text-ink">
                                {c.details}
                            </h2>
                            <dl className="m-0 flex flex-col text-body-sm">
                                {[
                                    [c.number, state.view.code, true],
                                    [c.learner, state.view.recipient],
                                    [c.course, state.view.course],
                                    [c.hours, state.view.hours],
                                    [c.completedOn, state.view.shortDate],
                                ]
                                    .filter(([, value]) => value)
                                    .map(([label, value, mono]) => (
                                        <div key={label} className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 border-b border-line-subtle py-2.5 last:border-b-0">
                                            <dt className="text-ink-3">{label}</dt>
                                            <dd className={cx('m-0 break-words font-medium text-ink', mono && 'break-all font-code text-caption')}>{value}</dd>
                                        </div>
                                    ))}
                            </dl>
                            <Button pill block leadingIcon={Download} loading={busy} onClick={download}>
                                {c.downloadPdf}
                            </Button>
                            <Button variant="secondary" pill block leadingIcon={Copy} onClick={copy}>
                                {c.copyLink}
                            </Button>
                            <Button variant="ghost" pill block leadingIcon={Printer} onClick={() => window.print()}>
                                {c.print}
                            </Button>
                            {/* The last step of issue → view → download → verify: the public check page. */}
                            <Link
                                href={`/verify/${encodeURIComponent(code)}`}
                                aria-label={c.openVerify}
                                className={cx('flex items-start gap-2 rounded-control-sm bg-subtle px-3 py-2 text-caption text-ink-2 underline-offset-4 ui-hover:text-brand-strong ui-hover:underline', focusRing)}
                            >
                                <Link2 aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
                                <span className="min-w-0 break-all font-code">{state.view.verifyUrl}</span>
                            </Link>
                        </aside>
                    </div>
                )}
            </div>
        </div>
    );
}

/** The certificate itself: name, course, hours/date, QR to the public verify page. */
function Paper({ view }) {
    return (
        <div className="flex aspect-[1.414] w-full flex-col items-center justify-center gap-1.5 rounded-tag border border-brand-tint px-4 py-5 text-center sm:gap-2.5 sm:px-10">
            <span className="flex items-center gap-2 text-body font-semibold text-ink sm:text-h4">
                <img src="/brand/gsu-mark.svg" alt="" width={24} height={24} />
                GoSkillUp
            </span>
            <p className="m-0 text-h3 text-ink sm:text-[36px] sm:leading-[52px]">{c.certificate}</p>
            <p className="m-0 text-caption text-ink-2 sm:text-body">{c.givenTo}</p>
            <p className="m-0 break-words text-h3 text-brand-strong sm:text-h2">{view.recipient}</p>
            <p className="m-0 text-caption text-ink-2 sm:text-body">{c.completedCourse}</p>
            <p className="m-0 break-words text-body font-semibold text-ink sm:text-h4">{view.course}</p>
            <p className="m-0 text-caption text-ink-2 sm:text-body-sm">{c.studyLine(view.hours, view.date)}</p>
            <div className="mt-1 flex flex-col items-center gap-1">
                <QRCode value={view.verifyUrl} size={88} label={c.qrLabel} showDownload={false} />
                <span className="max-w-full break-all font-code text-[10px] text-ink-3">{view.code}</span>
            </div>
        </div>
    );
}
