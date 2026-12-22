import { notFound } from 'next/navigation';
import { isTinCanEnabled } from '@/lib/tincan/feature-flag';

export const dynamic = 'force-dynamic';

export default function LaunchLayout({ children }) {
    if (!isTinCanEnabled()) notFound();
    return children;
}
