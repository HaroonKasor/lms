'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search, Users } from 'lucide-react';
import { Avatar, Button, CourseCard, EmptyState, ErrorState, PathCard, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { AskAiLink, FilterChip, SearchField, SuggestionChip } from './parts';
import { CONTAINER } from './layoutClasses';
import { CardGridSkeleton } from './Skeletons';
import { SEARCH_TYPES, catalogHref, cleanQuery, queryTerms, searchHref } from './query';
import { c } from './strings';

const GRID = {
    courses: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
    paths: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    instructors: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
};

/**
 * /search body (Figma B10.1 447:14606, B10.2 447:14856), grouped as
 * GET /api/search answers: courses, paths and instructors with counts.
 * A new query is a navigation (router.push, Enter or the arrow button only:
 * nothing is sent while typing); the type chips replace the URL.
 */
export default function SearchView({ query, result }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [text, setText] = useState(query.q);
    const [propQ, setPropQ] = useState(query.q);
    if (query.q !== propQ) {
        setPropQ(query.q);
        setText(query.q);
    }

    const submit = (raw) => {
        const q = cleanQuery(raw);
        startTransition(() => router.push(searchHref({ q, type: query.type }), { scroll: false }));
    };
    const setType = (type) => startTransition(() => router.replace(searchHref({ q: query.q, type }), { scroll: false }));
    const retry = () => startTransition(() => router.refresh());

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:pb-[88px] sm:pt-8')}>
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <SearchField
                    variant="pill"
                    value={text}
                    onChange={setText}
                    onSubmit={submit}
                    onClear={() => setText('')}
                    label={c.searchLabel}
                    placeholder={c.searchAllPlaceholder}
                    autoFocus={!query.q && query.type !== 'instructors'}
                />
                <AskAiLink className="shrink-0" />
            </div>

            <section aria-label={c.searchRegion} aria-busy={pending || undefined} className="flex min-w-0 flex-col gap-6">
                {pending ? <CardGridSkeleton count={4} label={c.loadingResults} columns={GRID.courses.replace('grid-cols-1 ', '')} /> : <Body query={query} result={result} setType={setType} retry={retry} />}
            </section>
        </div>
    );
}

function Body({ query, result, setType, retry }) {
    switch (result.kind) {
        case 'prompt':
            return (
                <>
                    <h1 className="sr-only">{c.searchPageTitle}</h1>
                    <EmptyState icon={Search} title={c.searchPrompt} className="rounded-control border border-line py-14" />
                </>
            );
        case 'short':
            return (
                <>
                    <h1 className="sr-only">{c.searchPageTitle}</h1>
                    <EmptyState icon={Search} title={c.searchTooShort} className="rounded-control border border-line py-14" />
                </>
            );
        case 'error':
            return (
                <>
                    <h1 className="sr-only">{c.searchPageTitle}</h1>
                    <ErrorState title={c.searchError} message={result.error?.message} onRetry={retry} retryLabel={c.retry} />
                </>
            );
        case 'instructors':
            return (
                <>
                    <h1 className="m-0 text-h3 text-ink">{c.allInstructors}</h1>
                    {result.items.length ? (
                        <InstructorGrid items={result.items} />
                    ) : (
                        <EmptyState icon={Users} title={c.noInstructors} className="rounded-control border border-line py-14" />
                    )}
                </>
            );
        default:
            return <Results query={query} data={result.data} setType={setType} />;
    }
}

function Results({ query, data, setType }) {
    if (data.total === 0) return <NoResults query={query} data={data} />;
    const type = query.type;
    const shown = type === 'all' ? ['courses', 'paths', 'instructors'].filter((key) => data[key].length) : [type];

    return (
        <>
            <h1 className="m-0 break-words text-h3 text-ink" aria-live="polite">
                {c.foundFor(data.total, query.q)}
            </h1>
            <div role="group" aria-label={c.searchTypes} className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 hide-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                {SEARCH_TYPES.map((key) => (
                    <FilterChip key={key} active={type === key} onClick={() => setType(key)}>
                        {c.typeWithCount(c.types[key], key === 'all' ? data.total : data.counts[key])}
                    </FilterChip>
                ))}
            </div>

            {type !== 'all' && data.counts[type] === 0 ? (
                <EmptyState
                    icon={Search}
                    title={c.noneInType}
                    className="rounded-control border border-line py-12"
                    action={
                        <Button variant="secondary" pill onClick={() => setType('all')}>
                            {c.showAllTypes}
                        </Button>
                    }
                />
            ) : (
                shown.map((key) => <Group key={key} kind={key} query={query} data={data} />)
            )}
        </>
    );
}

function Group({ kind, query, data }) {
    const headingId = `search-group-${kind}`;
    const items = data[kind];
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-4 pt-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 id={headingId} className="m-0 text-h4 text-ink">
                    {c.types[kind]} <span className="text-body font-medium text-ink-3 tabular-nums">({c.groupCount(data.counts[kind])})</span>
                </h2>
                {kind === 'courses' ? (
                    <Link
                        href={catalogHref({ q: query.q })}
                        aria-label={c.seeAllCourses(query.q)}
                        className={cx('inline-flex items-center gap-1.5 rounded-tag text-body font-semibold text-brand-strong', colorTransition, focusRing, 'ui-hover:text-ink')}
                    >
                        {c.seeAll}
                        <ArrowRight aria-hidden="true" size={16} />
                    </Link>
                ) : null}
            </div>
            {kind === 'instructors' ? (
                <InstructorGrid items={items} />
            ) : (
                <ul className={cx('m-0 grid list-none gap-7 p-0', GRID[kind])}>
                    {items.map((item, index) => (
                        <li key={item.id} className="min-w-0">
                            {kind === 'courses' ? <CourseCard course={item} priority={index < 4} className="h-full" /> : <PathCard path={item} className="h-full" />}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function InstructorGrid({ items }) {
    return (
        <ul className={cx('m-0 grid list-none gap-4 p-0', GRID.instructors)}>
            {items.map((person) => (
                <li key={person.id} className="min-w-0">
                    <Link
                        href={`/instructors/${encodeURIComponent(person.id)}`}
                        className={cx('group flex h-full min-w-0 items-center gap-3 rounded-control-sm border border-line bg-surface p-4', colorTransition, focusRing, 'ui-hover:border-line-strong')}
                    >
                        <Avatar name={person.name} src={person.avatarUrl} size="lg" />
                        <span className="flex min-w-0 flex-col">
                            <span className="truncate text-body-lg font-medium text-ink group-hover:text-brand-strong">{person.name}</span>
                            {person.headline ? <span className="line-clamp-1 text-body-sm text-ink-2">{person.headline}</span> : null}
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

/** B10.2 (447:14945): nothing found; try the words one by one, a category, or the AI finder. */
function NoResults({ query, data }) {
    const terms = queryTerms(query.q);
    return (
        <>
            <h1 className="m-0 break-words text-h3 text-ink" aria-live="polite">
                {c.noResultsFor(query.q)}
            </h1>
            <div className="flex flex-col gap-5 rounded-control border border-line px-5 py-10 sm:px-8 sm:py-14">
                {terms.length || data.suggestions.length || query.type !== 'all' ? (
                    <>
                        <h2 className="m-0 text-h4 text-ink">{c.tryThis}</h2>
                        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                            {terms.map((term) => (
                                <li key={`q-${term}`}>
                                    <SuggestionChip href={searchHref({ q: term })}>{term}</SuggestionChip>
                                </li>
                            ))}
                            {data.suggestions.map((cat) => (
                                <li key={`cat-${cat.id}`}>
                                    <SuggestionChip href={catalogHref({ categories: [cat.id] })}>{cat.name}</SuggestionChip>
                                </li>
                            ))}
                            {query.type !== 'all' ? (
                                <li>
                                    <SuggestionChip href={searchHref({ q: query.q })}>{c.clearAllFilters}</SuggestionChip>
                                </li>
                            ) : null}
                        </ul>
                    </>
                ) : null}
                <AskAiLink lead={c.tellAi} />
            </div>
        </>
    );
}
