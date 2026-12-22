import Link from 'next/link';
import { ArrowLeft, ShieldX } from 'lucide-react';
import { buttonClasses } from '@/components/ui';
import { p } from './strings';

/**
 * I2 · 403 (Figma 349:33191): shown inside the admin shell when the signed-in
 * staff member may not use this page. One line and one way out; it never says
 * "sign in again" (that is the 401 dialog, which reads differently).
 */
export default function Forbidden() {
    return (
        <section
            aria-labelledby="forbidden-title"
            className="flex min-h-[min(560px,70dvh)] flex-col items-center justify-center gap-4 rounded-card border border-line bg-surface px-6 py-16 text-center shadow-elev-xs"
        >
            <span aria-hidden="true" className="inline-flex size-[72px] items-center justify-center rounded-pill bg-danger-soft text-danger">
                <ShieldX size={36} strokeWidth={1.75} />
            </span>
            <h1 id="forbidden-title" className="m-0 text-h3 text-ink">
                {p.forbiddenTitle}
            </h1>
            <Link href="/admin-dashboard" className={buttonClasses({ size: 'sm' })}>
                <ArrowLeft aria-hidden="true" size={16} />
                {p.backToDashboard}
            </Link>
        </section>
    );
}
