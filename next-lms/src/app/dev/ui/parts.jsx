// Layout helpers for the /dev/ui gallery only.

export function Section({ id, title, children }) {
    return (
        <section aria-labelledby={id} className="rounded-card border border-line bg-surface shadow-elev-xs">
            <h2 id={id} className="border-b border-line-subtle px-5 py-3.5 text-h4 text-ink">
                {title}
            </h2>
            <div className="flex flex-col gap-8 p-5">{children}</div>
        </section>
    );
}

export function Group({ title, children }) {
    return (
        <div className="flex min-w-0 flex-col gap-3">
            <h3 className="text-body-sm font-semibold text-ink-2">{title}</h3>
            {children}
        </div>
    );
}

/** One labelled sample in a wrapping grid. */
export function Cell({ label, children, wide = false }) {
    return (
        <div className={wide ? 'flex min-w-0 flex-col gap-2 sm:col-span-2' : 'flex min-w-0 flex-col gap-2'}>
            <span className="text-caption text-ink-3">{label}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-3">{children}</div>
        </div>
    );
}

export function Grid({ children, min = 140 }) {
    return (
        <div className="grid gap-x-6 gap-y-5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))` }}>
            {children}
        </div>
    );
}
