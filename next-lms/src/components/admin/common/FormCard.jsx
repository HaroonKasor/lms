import { cx } from '@/components/ui';

/**
 * Admin v2 form card (Figma "Card · …" in 530:61114): radius 20, border,
 * Shadow/XS; header 56 high with a subtle divider and a 16px medium title
 * (red * when required); body 20 / 24 padding.
 * `invalid` draws the red outline used in L-B2.5 when a whole card has errors.
 * No overflow clipping: dropdowns (Select, MultiSelect) inside a card must be able to overflow it.
 */
export function FormCard({ id, title, required = false, extra, invalid = false, className, bodyClassName, children, headingLevel = 2 }) {
    const Heading = `h${headingLevel}`;
    const titleId = id ? `${id}-title` : undefined;
    return (
        <section
            id={id}
            aria-labelledby={titleId}
            className={cx(
                'min-w-0 scroll-mt-24 rounded-card border bg-surface shadow-elev-xs',
                invalid ? 'border-danger-line' : 'border-line',
                className,
            )}
        >
            {title ? (
                <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-subtle px-6 py-3 max-sm:px-4">
                    <Heading id={titleId} className="m-0 inline-flex items-center gap-0.5 text-body-lg font-medium text-ink">
                        <span>{title}</span>
                        {required ? (
                            <span aria-hidden="true" className="text-danger-ink">
                                *
                            </span>
                        ) : null}
                    </Heading>
                    {extra}
                </div>
            ) : null}
            <div className={cx('flex flex-col gap-4 px-6 pb-6 pt-5 max-sm:px-4 max-sm:pb-5', bodyClassName)}>{children}</div>
        </section>
    );
}

/** Bottom action bar of a full-page form (Figma "Action bar"): left = leave, right = save actions. */
export function ActionBar({ start, end, className }) {
    return (
        <div
            className={cx(
                'flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-6 py-4 shadow-elev-xs max-sm:px-4',
                className,
            )}
        >
            <div className="flex items-center gap-2">{start}</div>
            <div className="flex flex-wrap items-center justify-end gap-3 max-sm:flex-1">{end}</div>
        </div>
    );
}

/** Two-column grid for form fields on wide screens (ui-design-rules §1), one column on phones. */
export function FieldGrid({ cols = 2, className, children }) {
    const colClass = cols === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
    return <div className={cx('grid grid-cols-1 gap-4', colClass, className)}>{children}</div>;
}
