'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/ui';

/**
 * Red error box whose retry re-renders the current route on the server
 * (router.refresh), for pages whose data is loaded by a server component.
 */
export default function RetryError({ title, message, retryLabel, className }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <div aria-busy={pending || undefined} className={className}>
            <ErrorState title={title} message={message} retryLabel={retryLabel} onRetry={() => startTransition(() => router.refresh())} />
        </div>
    );
}
