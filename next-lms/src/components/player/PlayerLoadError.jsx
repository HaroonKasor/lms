'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import PlayerShell from '@/components/shells/PlayerShell';
import { ErrorState } from '@/components/ui';

/** The player data could not be loaded (server error): red box + retry. */
export default function PlayerLoadError({ courseId }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <PlayerShell backHref={`/courses/${Number(courseId)}`} title="">
            <div aria-busy={pending || undefined}>
                <ErrorState onRetry={() => startTransition(() => router.refresh())} />
            </div>
        </PlayerShell>
    );
}
