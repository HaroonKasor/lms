'use client';

import Link from 'next/link';
import { Route, Search } from 'lucide-react';
import { EmptyState, PathCard, buttonClasses } from '@/components/ui';
import { cx, colorTransition, focusRing, touchTarget } from '@/components/ui/cx';
import RetryError from '@/components/catalog/RetryError';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { p } from './strings';

const chipBase = cx(
    'relative inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-pill border px-4 text-body font-medium',
    colorTransition,
    focusRing,
    touchTarget,
);

/** Category chip as a link (Learner/FilterChip, active = blue/600). */
function ChipLink({ href, active, children }) {
    return (
        <Link
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cx(chipBase, active ? 'border-brand bg-brand text-on-brand ui-hover:bg-brand-strong' : 'border-line bg-surface text-ink-2 ui-hover:border-line-strong ui-hover:text-ink')}
        >
            {children}
        </Link>
    );
}

/** B3.1 list · B3.2 empty in a category · error with retry. */
export default function PathsList({ data, error }) {
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:gap-8 sm:pb-[88px] sm:pt-10')}>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
                <h1 className="m-0 text-h2 text-ink sm:text-h1">{p.listTitle}</h1>
                {data ? <p className="m-0 text-body-sm text-ink-2 tabular-nums">{p.pathCount(data.paths.length)}</p> : null}
            </div>

            {error || !data ? (
                <RetryError title={p.listError} retryLabel={p.retry} />
            ) : data.total === 0 ? (
                <EmptyState icon={Route} title={p.emptyAll} className="rounded-control border border-line py-14" />
            ) : (
                <>
                    {data.categories.length ? (
                        <nav aria-label={p.categories} className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 hide-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                            <ChipLink href="/paths" active={!data.selected}>
                                {p.allCategories}
                            </ChipLink>
                            {data.categories.map((cat) => (
                                <ChipLink key={cat.id} href={`/paths?category=${encodeURIComponent(cat.id)}`} active={data.selected === cat.id}>
                                    {cat.name}
                                </ChipLink>
                            ))}
                        </nav>
                    ) : null}

                    {data.paths.length ? (
                        <ul className="m-0 grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
                            {data.paths.map((path) => (
                                <li key={path.id} className="min-w-0">
                                    <PathCard path={path} className="h-full" />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="flex flex-col items-center gap-4 rounded-control border border-line px-4 py-16 text-center">
                            <span aria-hidden="true" className="inline-flex size-12 items-center justify-center rounded-pill bg-brand-soft">
                                <Search size={22} className="text-brand" />
                            </span>
                            <p className="m-0 text-body-lg font-semibold text-ink">{p.emptyInCategory}</p>
                            <Link href="/paths" className={buttonClasses({ variant: 'secondary', size: 'md', pill: true })}>
                                {p.seeAllPaths}
                            </Link>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
