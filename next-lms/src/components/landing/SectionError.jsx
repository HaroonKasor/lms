'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/ui';
import { landingStrings } from './strings';

/**
 * Error state for a server-rendered landing section (ui-design-rules §3):
 * red box + "ลองใหม่". Retrying re-runs the server components of this page
 * with router.refresh(), so only fresh data comes back, no full reload.
 */
export default function SectionError({ title, className }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <ErrorState
            title={title}
            retryLabel={landingStrings.retry}
            onRetry={() => {
                if (!pending) startTransition(() => router.refresh());
            }}
            className={className}
        />
    );
}
