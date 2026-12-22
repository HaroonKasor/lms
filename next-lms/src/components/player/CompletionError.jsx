'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/ui';
import { s } from './strings';

/** The completion data could not be loaded: red box + retry. */
export default function CompletionError() {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <div aria-busy={pending || undefined} className="bg-canvas px-4 py-12">
            <ErrorState title={s.doneError} onRetry={() => startTransition(() => router.refresh())} />
        </div>
    );
}
