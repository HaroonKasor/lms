'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { Button, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import SystemPage from './SystemPage';
import { s } from './strings';

/**
 * B15.2 body (Figma 259:11089): "ระบบขัดข้อง", [ลองใหม่] [ติดต่อเรา] and a
 * reference id taken from `error.digest` — the server-side log key. The
 * error message and stack are never shown: server errors arrive here
 * already redacted, and client errors may contain internals.
 */
export default function ErrorContent({ error, onRetry }) {
    const digest = error && typeof error === 'object' && typeof error.digest === 'string' ? error.digest : null;
    const reference = digest ? `ERR-${digest.slice(0, 12).toUpperCase()}` : null;
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(reference);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };

    const contactHref = reference ? `/contact?topic=technical&ref=${encodeURIComponent(reference)}` : '/contact?topic=technical';

    return (
        <SystemPage eyebrow={s.error500Eyebrow} title={s.error500Title} figure="500" tone="danger">
            <div className="flex flex-wrap gap-3">
                <Button pill leadingIcon={RotateCcw} onClick={onRetry}>
                    {s.retry}
                </Button>
                <Link href={contactHref} className={buttonClasses({ variant: 'secondary', size: 'md', pill: true })}>
                    {s.contact}
                </Link>
            </div>
            {reference ? (
                <div className="flex w-fit max-w-full items-center gap-3 rounded-control-sm bg-subtle px-3 py-2 text-body-sm">
                    <span className="text-ink-3">{s.reference}</span>
                    <code className="font-code text-ink">{reference}</code>
                    <button
                        type="button"
                        onClick={copy}
                        aria-label={copied ? s.copied : s.copyReference}
                        className={cx('relative inline-flex size-8 cursor-pointer items-center justify-center rounded-control-sm text-ink-3', colorTransition, focusRing, 'ui-hover:bg-hover ui-hover:text-ink')}
                    >
                        {copied ? <Check aria-hidden="true" size={16} className="text-success" /> : <Copy aria-hidden="true" size={16} />}
                    </button>
                    <span className="sr-only" aria-live="polite">
                        {copied ? s.copied : ''}
                    </span>
                </div>
            ) : null}
        </SystemPage>
    );
}
