'use client';

import { ListChecks, RotateCcw, Search, TriangleAlert } from 'lucide-react';
import Button from './Button';
import { cx } from './cx';
import { t } from './strings';

/**
 * The non-data list states (ui-design-rules §3), Figma "สถานะของรายการ"
 * (395:37755 / L-H1). Loading is Skeleton; these are the other three.
 * No helper sub-lines: a title and, at most, one action.
 */

/** Nothing exists yet. `action` is usually the "create" button. */
export function EmptyState({ title = t.emptyTitle, icon: Icon = ListChecks, action, className }) {
    return (
        <div className={cx('flex flex-col items-center justify-center gap-3 px-4 py-10 text-center', className)}>
            <Icon aria-hidden="true" size={32} strokeWidth={1.5} className="text-ink-3" />
            <p className="m-0 text-body font-medium text-ink">{title}</p>
            {action ? <div className="flex flex-wrap justify-center gap-2">{action}</div> : null}
        </div>
    );
}

/** Data exists, but the current search / filters match nothing. */
export function NoResultsState({ title = t.noResultsTitle, action, className }) {
    return <EmptyState title={title} icon={Search} action={action} className={className} />;
}

/**
 * Loading failed. Red box + retry so it never looks like "no data".
 * `message` is the backend's text when there is one (it beats a fallback);
 * Figma shows it as the second line of the box.
 */
export function ErrorState({ title = t.errorTitle, message, onRetry, retryLabel = t.retry, className }) {
    return (
        <div className={cx('flex justify-center px-4 py-8', className)}>
            <div
                role="alert"
                className="flex w-full max-w-state-box flex-wrap items-center gap-3 rounded-panel border border-danger-line bg-danger-soft p-4 sm:w-auto"
            >
                <div className="flex min-w-0 shrink grow basis-64 items-start gap-3">
                    <TriangleAlert aria-hidden="true" size={20} className="mt-px shrink-0 text-danger" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-danger-ink">
                        <p className="m-0 text-body font-semibold">{title}</p>
                        {message ? <p className="m-0 text-body-sm">{message}</p> : null}
                    </div>
                </div>
                {onRetry ? (
                    <Button variant="secondary" size="sm" leadingIcon={RotateCcw} onClick={onRetry}>
                        {retryLabel}
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
