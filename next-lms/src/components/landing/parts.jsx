import Link from 'next/link';
import { ArrowRight, Award } from 'lucide-react';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { landingStrings } from './strings';

// Small building blocks shared by the landing sections. No hooks, so both
// server sections and the client finder can use them.

/** 1200px content column inside the 1440 frame (Figma px 120), 16/40px gutters below. */
export const CONTAINER = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10 xl:px-[120px]';

/** "ดู… →" text link (Body/Default SemiBold, blue/700, 16px arrow). */
export function ArrowLink({ href, tone = 'brand', className, children }) {
    return (
        <Link
            href={href}
            className={cx(
                'group inline-flex min-h-11 w-fit items-center gap-1.5 rounded-tag text-body font-semibold sm:min-h-0',
                tone === 'inverse' ? 'text-on-brand ui-hover:text-brand-tint' : 'text-brand-strong ui-hover:text-ink',
                colorTransition,
                focusRing,
                className,
            )}
        >
            {children}
            <ArrowRight aria-hidden="true" size={16} className="shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" />
        </Link>
    );
}

/** Section title row: Heading/H1 (32/48) with an optional "see all" link on the right. */
export function SectionHead({ id, title, link }) {
    return (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <h2 id={id} className="m-0 min-w-0 flex-1 text-h2 text-ink sm:text-h1">
                {title}
            </h2>
            {link ? <ArrowLink href={link.href}>{link.label}</ArrowLink> : null}
        </div>
    );
}

/** The blue "ถาม AI" tag in the finder and the answer cards. */
export function AiTag({ className }) {
    return (
        <span className={cx('inline-flex shrink-0 rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong', className)}>
            {landingStrings.finder.tag}
        </span>
    );
}

/**
 * Numbered dot above a timeline slot, joined to its neighbours by a
 * blue/300 line (Figma "Dot row" in 413:12615 and 419:12738). Decorative:
 * the order is already in the <ol>. Hidden on phones, where slots stack.
 */
export function DotRow({ index, count, certificate = false, className }) {
    const first = index === 0;
    const last = index === count - 1;
    return (
        <div aria-hidden="true" className={cx('relative h-7', className)}>
            {count > 1 ? (
                <span className={cx('absolute top-[13px] h-0.5 bg-brand-line', first ? 'left-1/2 -right-2' : last ? '-left-2 right-1/2' : '-left-2 -right-2')} />
            ) : null}
            <span
                className={cx(
                    'absolute left-1/2 top-0 flex size-7 -translate-x-1/2 items-center justify-center rounded-pill text-body-sm font-medium',
                    certificate ? 'border-2 border-brand bg-surface text-brand' : 'bg-brand text-on-brand',
                )}
            >
                {certificate ? <Award size={16} /> : index + 1}
            </span>
        </div>
    );
}
