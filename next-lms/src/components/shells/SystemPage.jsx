import { cx } from '@/components/ui';

/**
 * Shared layout of the system pages (Figma 404 259:11030, 500 259:11089,
 * maintenance 259:11152): text and actions on the left; on wide screens a
 * large pale figure ("404", "500", "02:00") crossed by a progress track that
 * stops at a coloured dot — the "learning track interrupted" motif.
 * The figure is decorative (aria-hidden); everything that matters is in the
 * left column.
 */
const DOT = { brand: 'bg-brand', danger: 'bg-danger', warn: 'bg-warn' };

export default function SystemPage({ eyebrow, title, figure, tone = 'brand', children }) {
    return (
        <section className="mx-auto grid min-h-[calc(100dvh-140px)] w-full max-w-[1200px] items-center gap-10 px-4 py-12 sm:px-10 lg:grid-cols-2 lg:px-20">
            <div className="flex min-w-0 flex-col gap-4">
                {eyebrow ? <p className="m-0 text-body-sm text-ink-2">{eyebrow}</p> : null}
                <h1 className="m-0 text-h1 text-ink">{title}</h1>
                {children}
            </div>
            <div aria-hidden="true" className="relative hidden h-64 select-none items-center justify-center lg:flex">
                {figure ? (
                    <span className="font-brand text-[160px] font-semibold leading-none tracking-tight text-brand-tint tabular-nums">{figure}</span>
                ) : null}
                <span className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center">
                    <span className="h-0.5 flex-[1.4] rounded-pill bg-brand" />
                    <span className={cx('size-4 shrink-0 rounded-pill ring-4 ring-surface', DOT[tone] || DOT.brand)} />
                    <span className="h-0 flex-1 border-t-2 border-dashed border-line-strong" />
                </span>
            </div>
        </section>
    );
}
