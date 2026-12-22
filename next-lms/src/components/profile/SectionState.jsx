'use client';

import { ErrorState, Skeleton } from '@/components/ui';
import { useProfile } from './ProfileFrame';
import { p } from './strings';

/**
 * Loading / error for the profile data every section needs. Renders the
 * section only once the profile is ready (`children(profile)`).
 */
export default function SectionState({ children }) {
    const { status, profile, error, reload } = useProfile();
    if (status === 'loading') {
        return (
            <div role="status" aria-busy="true" aria-label={p.loading} className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-6">
                <Skeleton width={160} height={20} />
                <div className="grid gap-4 sm:grid-cols-2">
                    {[0, 1, 2, 3].map((n) => (
                        <div key={n} className="flex flex-col gap-2">
                            <Skeleton width={80} height={12} />
                            <Skeleton width="100%" height={40} rounded="rounded-control" />
                        </div>
                    ))}
                </div>
            </div>
        );
    }
    if (status === 'error') {
        return <ErrorState title={p.loadError} message={error} onRetry={reload} retryLabel={p.retry} className="rounded-panel border border-line bg-surface" />;
    }
    return children(profile);
}
