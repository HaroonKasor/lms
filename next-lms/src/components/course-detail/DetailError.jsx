'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { ErrorState } from '@/components/ui';
import { s } from './strings';

/** The course API failed (not a 404): red box + retry, never "no data". */
export default function DetailError({ onRetry }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const retry = onRetry || (() => startTransition(() => router.refresh()));
    return (
        <div className="mx-auto w-full max-w-[1200px] px-4 py-16 sm:px-6 xl:px-0" aria-busy={pending || undefined}>
            <ErrorState title={s.loadFailed} onRetry={retry} />
        </div>
    );
}
