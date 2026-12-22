'use client';

import { CircleAlert, RotateCcw, TriangleAlert } from 'lucide-react';
import { Button, cx } from '@/components/ui';
import { s } from './strings';

/**
 * B6.4 — Learner/Banner above the video when a progress save fails.
 * retrying: amber, retries on its own, watching continues.
 * failed:   red, the backoff ran out → one button to try again now.
 * stopped:  red, the server refused for good (e.g. enrolment ended) — its
 *           own message wins over ours.
 * The icon always leads, so the state never rests on colour alone.
 */
export default function SaveBanner({ status, message, onRetry }) {
    if (!status || status === 'ok') return null;
    const warning = status === 'retrying';
    const Icon = warning ? TriangleAlert : CircleAlert;
    let text = s.saveRetrying;
    if (status === 'failed') text = s.saveFailed;
    if (status === 'stopped') text = message || s.saveStopped;
    return (
        <div
            role={warning ? 'status' : 'alert'}
            className={cx(
                'flex min-h-12 flex-wrap items-center gap-3 rounded-control-sm border px-4 py-2.5',
                warning ? 'border-warn bg-warn-soft' : 'border-danger-line bg-danger-soft',
            )}
        >
            <Icon aria-hidden="true" size={20} className={cx('shrink-0', warning ? 'text-warn-icon' : 'text-danger')} />
            <p className="m-0 min-w-0 flex-1 text-body font-medium text-ink">{text}</p>
            {status === 'failed' ? (
                <Button variant="secondary" size="sm" leadingIcon={RotateCcw} onClick={onRetry}>
                    {s.saveRetryNow}
                </Button>
            ) : null}
        </div>
    );
}
