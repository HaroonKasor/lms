'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { CONTAINER } from '@/components/catalog/layoutClasses';

/** The page's server data failed to load: red box + retry (re-runs the server page). */
export default function PageLoadError({ title, retryLabel }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className={cx(CONTAINER, 'pb-16 pt-10')} aria-busy={pending || undefined}>
                <ErrorState title={title} retryLabel={retryLabel} onRetry={() => startTransition(() => router.refresh())} />
            </div>
        </div>
    );
}
