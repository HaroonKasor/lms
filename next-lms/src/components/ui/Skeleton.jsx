import { cx } from './cx';

/**
 * Loading placeholder bar (Figma L-H1 "กำลังโหลด": 14px bars on bg/muted).
 * Purely visual: wrap a group of them in an element with aria-busy and a
 * screen-reader label, as DataTable does.
 */
export default function Skeleton({ className, width, height = 14, rounded = 'rounded-tag' }) {
    return (
        <span
            aria-hidden="true"
            style={{ width, height }}
            className={cx('block max-w-full animate-pulse bg-muted motion-reduce:animate-none', rounded, className)}
        />
    );
}

/** A few stacked lines, last one shorter. */
export function SkeletonText({ lines = 3, className }) {
    return (
        <span aria-hidden="true" className={cx('flex flex-col gap-2', className)}>
            {Array.from({ length: lines }, (_, i) => (
                <Skeleton key={i} width={i === lines - 1 && lines > 1 ? '60%' : '100%'} />
            ))}
        </span>
    );
}
