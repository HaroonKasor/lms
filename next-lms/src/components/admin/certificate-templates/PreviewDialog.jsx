'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, ExternalLink, FileText, RotateCw } from 'lucide-react';
import { Button, Modal, Skeleton } from '@/components/ui';
import { previewPdf } from './api';
import { c } from './strings';

/** Message for a failed preview: 503 = the PDF renderer is not available here. */
export function previewMessage(result) {
    if (result?.status === 0) return c.previewNetwork;
    if (result?.status === 404) return c.notFound;
    if (result?.status === 503 || result?.error?.code === 'PDF_UNAVAILABLE') return c.previewUnavailable;
    return c.previewError;
}

/**
 * PDF preview through POST …/:id/preview (sample learner data, no real
 * learner). Shown in an iframe from a blob: URL (CSP frame-src allows blob:),
 * revoked on close; failures read as a red box with retry.
 */
export default function PreviewDialog({ template, onClose, onUnauthorized }) {
    return template ? <PreviewBody template={template} onClose={onClose} onUnauthorized={onUnauthorized} /> : null;
}

function PreviewBody({ template, onClose, onUnauthorized }) {
    const [state, setState] = useState({ status: 'loading', url: null, message: '' });
    const urlRef = useRef(null);
    // Parents pass inline callbacks; keep the latest without refetching the PDF.
    const handlers = useRef({ onClose, onUnauthorized });
    useEffect(() => {
        handlers.current = { onClose, onUnauthorized };
    });

    // The state starts as "loading"; the effect only fetches (no synchronous setState there).
    const fetchPdf = useCallback(() => {
        previewPdf(template.id).then((result) => {
            if (result.status === 401) {
                handlers.current.onUnauthorized?.();
                handlers.current.onClose();
                return;
            }
            if (!result.ok) {
                setState({ status: 'error', url: null, message: previewMessage(result) });
                return;
            }
            const url = URL.createObjectURL(result.blob);
            if (urlRef.current) URL.revokeObjectURL(urlRef.current);
            urlRef.current = url;
            setState({ status: 'ready', url, message: '' });
        });
    }, [template.id]);

    useEffect(() => {
        fetchPdf();
        return () => {
            if (urlRef.current) URL.revokeObjectURL(urlRef.current);
            urlRef.current = null;
        };
    }, [fetchPdf]);

    const retry = () => {
        setState({ status: 'loading', url: null, message: '' });
        fetchPdf();
    };

    return (
        <Modal
            open
            onClose={onClose}
            size="lg"
            icon={FileText}
            title={c.previewTitle}
            footer={
                <>
                    {state.status === 'ready' ? (
                        <a href={state.url} target="_blank" rel="noopener noreferrer" className="mr-auto inline-flex items-center gap-1.5 text-body-sm font-medium text-brand-strong ui-hover:underline">
                            <ExternalLink aria-hidden="true" size={16} />
                            {c.openPdf}
                        </a>
                    ) : null}
                    <Button variant="secondary" onClick={onClose}>
                        {c.close}
                    </Button>
                </>
            }
        >
            {state.status === 'loading' ? (
                <div role="status" className="flex flex-col gap-3">
                    <span className="sr-only">{c.previewLoading}</span>
                    <Skeleton height={360} className="rounded-panel" />
                </div>
            ) : state.status === 'error' ? (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control border border-danger-line bg-danger-soft px-4 py-3">
                    <CircleAlert aria-hidden="true" size={20} className="shrink-0 text-danger" />
                    <p className="m-0 min-w-0 flex-1 text-body text-danger-ink">{state.message}</p>
                    <Button size="sm" variant="secondary" leadingIcon={RotateCw} onClick={retry}>
                        {c.retry}
                    </Button>
                </div>
            ) : (
                <iframe title={c.previewFrame(template.name)} src={state.url} className="h-[min(70dvh,560px)] w-full rounded-panel border border-line" />
            )}
        </Modal>
    );
}
