'use client';

import PublicShell from '@/components/shells/PublicShell';
import ErrorContent from '@/components/shells/ErrorContent';

// B15.2 for errors below the root layout. Shows a reference id from
// error.digest only — never the message or stack.
export default function Error({ error, retry, reset }) {
    return (
        <PublicShell activeHref={null}>
            <ErrorContent error={error} onRetry={() => (retry || reset)?.()} />
        </PublicShell>
    );
}
