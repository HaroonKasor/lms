'use client';

import { useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, SlidersHorizontal } from 'lucide-react';
import { Button, CourseCard, Drawer, EmptyState, ErrorState, Select, buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing, touchTarget } from '@/components/ui/cx';
import CatalogPager from './CatalogPager';
import FilterRail from './FilterRail';
import { AskAiLink, FilterChip, RemovableChip, SearchField } from './parts';
import { CONTAINER } from './layoutClasses';
import { ResultsSkeleton } from './Skeletons';
import {
    SORTS,
    catalogHref,
    cleanQuery,
    clearCatalogAll,
    clearCatalogFilters,
    countFilters,
    patchCatalogQuery,
    toggleCategory,
} from './query';
import { c } from './strings';

export const SEARCH_DEBOUNCE_MS = 400;

/**
 * /courses body (Figma B1.1 472:14456, B1.1b 472:14784, B1.1c 472:15014).
 *
 * The server renders `data` for the URL; every control here only changes the
 * URL (router.replace inside a transition), so each filter state is a link and
 * back/forward restore it. While the next result renders, the results column
 * shows the B1.1c skeleton and the controls already show the new choice
 * (useOptimistic).
 */
export default function CatalogView({ query, data, error }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [view, setView] = useOptimistic(query);
    const resultsRef = useRef(null);

    const navigate = (next, { scrollToResults = false } = {}) => {
        startTransition(() => {
            setView(next);
            router.replace(catalogHref(next), { scroll: false });
        });
        if (scrollToResults) resultsRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    };
    const change = (patch) => navigate(patchCatalogQuery(view, patch));
    const retry = () => startTransition(() => router.refresh());

    // Search text: typed locally, sent after a pause (no request per keystroke).
    const [text, setText] = useState(query.q);
    const [sentQ, setSentQ] = useState(query.q); // last text we asked for
    const [ours, setOurs] = useState(() => [query.q]); // q values we navigated to, newest last
    const [propQ, setPropQ] = useState(query.q);
    if (query.q !== propQ) {
        setPropQ(query.q);
        if (query.q === sentQ) setOurs([sentQ]);
        else if (!ours.includes(query.q)) {
            // The URL changed without the box (back/forward, a nav link): show its text.
            setText(query.q);
            setSentQ(query.q);
            setOurs([query.q]);
        }
    }
    const sendText = (raw) => {
        const q = cleanQuery(raw);
        setSentQ(q);
        setOurs((list) => [...list.slice(-9), q]);
        if (q !== view.q) navigate(patchCatalogQuery(view, { q }));
    };
    const navigateAll = (next) => {
        setText(next.q);
        setSentQ(next.q);
        setOurs((list) => [...list.slice(-9), next.q]);
        navigate(next);
    };
    useEffect(() => {
        if (cleanQuery(text) === sentQ) return undefined;
        const timer = setTimeout(() => sendText(text), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    });

    // Phone filters: a draft applied on "ใช้ตัวกรอง".
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [draft, setDraft] = useState(view);
    const openDrawer = () => {
        setDraft(view);
        setDrawerOpen(true);
    };
    const applyDraft = () => {
        setDrawerOpen(false);
        navigate(patchCatalogQuery(view, { categories: draft.categories, level: draft.level, format: draft.format, free: draft.free }));
    };
    const clearFromDrawer = () => {
        setDrawerOpen(false);
        navigate(clearCatalogFilters(view));
    };

    const facets = data?.facets;
    const filterCount = countFilters(view);
    const categoryName = (id) => facets?.categories.find((cat) => cat.id === id)?.name || id;

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-6 sm:gap-12 sm:pb-[88px] sm:pt-10')}>
            <section aria-labelledby="catalog-title" className="flex min-w-0 flex-col gap-5">
                <h1 id="catalog-title" className="m-0 text-h2 text-ink sm:text-h1">
                    {c.catalogTitle}
                </h1>
                <div className="flex min-w-0 items-center gap-3 lg:gap-4">
                    <SearchField
                        value={text}
                        onChange={setText}
                        onSubmit={sendText}
                        onClear={() => {
                            setText('');
                            sendText('');
                        }}
                        label={c.searchLabel}
                        placeholder={c.searchPlaceholder}
                    />
                    <div className="hidden shrink-0 xl:block">
                        <AskAiLink />
                    </div>
                    {data ? (
                        <Button variant="secondary" leadingIcon={SlidersHorizontal} onClick={openDrawer} aria-haspopup="dialog" className="lg:hidden">
                            {filterCount ? c.filtersWithCount(filterCount) : c.filters}
                        </Button>
                    ) : null}
                </div>
                <div className="-mt-1 xl:hidden">
                    <AskAiLink />
                </div>
                {facets?.categories.length ? (
                    <div role="group" aria-label={c.categoriesLabel} className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 hide-scrollbar sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                        <FilterChip active={view.categories.length === 0} onClick={() => change({ categories: [] })}>
                            {c.allCategories}
                        </FilterChip>
                        {facets.categories.map((cat) => (
                            <FilterChip key={cat.id} active={view.categories.includes(cat.id)} onClick={() => navigate(toggleCategory(view, cat.id))}>
                                {cat.name}
                            </FilterChip>
                        ))}
                    </div>
                ) : null}
            </section>

            <div className="flex min-w-0 gap-8">
                {facets ? (
                    <aside aria-label={c.filters} className="hidden w-[264px] shrink-0 lg:block">
                        <FilterRail
                            value={view}
                            facets={facets}
                            onChange={change}
                            onToggleCategory={(id) => navigate(toggleCategory(view, id))}
                            onClear={filterCount ? () => navigate(clearCatalogFilters(view)) : undefined}
                        />
                    </aside>
                ) : null}

                <section ref={resultsRef} aria-label={c.resultsRegion} aria-busy={pending || undefined} className="flex min-w-0 flex-1 scroll-mt-24 flex-col gap-6">
                    {error || !data ? (
                        <ErrorState title={c.catalogError} onRetry={retry} retryLabel={c.retry} />
                    ) : pending ? (
                        <ResultsSkeleton />
                    ) : (
                        <Results
                            data={data}
                            view={view}
                            filterCount={filterCount}
                            categoryName={categoryName}
                            change={change}
                            navigate={navigate}
                            navigateAll={navigateAll}
                        />
                    )}
                </section>
            </div>

            {facets ? (
                <Drawer
                    open={drawerOpen}
                    onClose={() => setDrawerOpen(false)}
                    title={c.filters}
                    size="sm"
                    footer={
                        <>
                            <Button variant="secondary" onClick={clearFromDrawer}>
                                {c.clearFilters}
                            </Button>
                            <Button onClick={applyDraft}>{c.applyFilters}</Button>
                        </>
                    }
                >
                    <FilterRail
                        value={draft}
                        facets={facets}
                        showCategories
                        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
                        onToggleCategory={(id) => setDraft((d) => toggleCategory(d, id))}
                    />
                </Drawer>
            ) : null}
        </div>
    );
}

function Results({ data, view, filterCount, categoryName, change, navigate, navigateAll }) {
    const heading = view.q ? c.foundCoursesFor(data.total, view.q) : c.showingCourses(data.total);
    const chips = [
        ...view.categories.map((id) => ({ key: `cat-${id}`, label: categoryName(id), remove: () => navigate(toggleCategory(view, id)) })),
        ...(view.level ? [{ key: 'level', label: c.chipLevel(c.levels[view.level]), remove: () => change({ level: '' }) }] : []),
        ...(view.format ? [{ key: 'format', label: c.chipFormat(c.formats[view.format]), remove: () => change({ format: '' }) }] : []),
        ...(view.free ? [{ key: 'free', label: c.chipFree, remove: () => change({ free: false }) }] : []),
    ];

    if (data.catalogueSize === 0) {
        return <EmptyState title={c.emptyCatalog} className="rounded-control border border-line py-12" />;
    }

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                    <h2 className="m-0 min-w-0 break-words text-h4 text-ink" aria-live="polite">
                        {heading}
                    </h2>
                    {chips.length ? (
                        <ul aria-label={c.activeFilters} className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
                            {chips.map((chip) => (
                                <li key={chip.key} className="max-w-full">
                                    <RemovableChip label={chip.label} onRemove={chip.remove} />
                                </li>
                            ))}
                            {filterCount ? (
                                <li>
                                    <button
                                        type="button"
                                        onClick={() => navigate(clearCatalogFilters(view))}
                                        className={cx('relative cursor-pointer rounded-tag text-body-sm font-medium text-brand-strong underline underline-offset-4', colorTransition, focusRing, touchTarget, 'ui-hover:text-ink')}
                                    >
                                        {c.clearFilters}
                                    </button>
                                </li>
                            ) : null}
                        </ul>
                    ) : null}
                </div>
                <div className="w-[220px] shrink-0 max-sm:w-full">
                    <Select
                        aria-label={c.sortLabel}
                        prefix={c.sortPrefix}
                        options={SORTS.map((id) => ({ value: id, label: c.sorts[id] }))}
                        value={view.sort}
                        onChange={(sort) => change({ sort })}
                        size="lg"
                        pill
                    />
                </div>
            </div>

            {data.total === 0 ? (
                <FilteredEmpty data={data} view={view} navigateAll={navigateAll} />
            ) : (
                <>
                    <ul className="m-0 grid list-none grid-cols-1 gap-7 p-0 sm:grid-cols-2 xl:grid-cols-3">
                        {data.items.map((course, index) => (
                            <li key={course.id} className="min-w-0">
                                <CourseCard course={course} priority={index < 3} className="h-full" />
                            </li>
                        ))}
                    </ul>
                    <CatalogPager
                        page={data.page}
                        pageCount={data.pageCount}
                        hrefFor={(page) => catalogHref({ ...view, page })}
                        onNavigate={(page) => navigate({ ...view, page }, { scrollToResults: true })}
                    />
                </>
            )}
        </>
    );
}

/** B1.1b (472:14935): nothing matches; clear everything, try a category, or start with the popular ones. */
function FilteredEmpty({ data, view, navigateAll }) {
    const chipClass = cx(
        'relative inline-flex h-9 items-center whitespace-nowrap rounded-pill border border-line bg-surface px-4 text-body font-medium text-ink-2',
        colorTransition,
        focusRing,
        touchTarget,
        'ui-hover:border-line-strong ui-hover:text-ink',
    );
    const suggestionState = (id) => ({ ...clearCatalogAll(view), categories: [id] });
    return (
        <>
            <div className="flex flex-col items-center gap-4 rounded-control border border-line bg-surface px-4 py-12 text-center sm:px-8">
                <span aria-hidden="true" className="inline-flex size-16 items-center justify-center rounded-control-sm bg-muted">
                    <Search size={32} strokeWidth={1.75} className="text-ink-icon" />
                </span>
                <p className="m-0 text-h3 text-ink">{c.noMatchFilters}</p>
                <button type="button" onClick={() => navigateAll(clearCatalogAll(view))} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                    {c.clearAllFilters}
                </button>
                {data.suggestions.length ? (
                    <div className="flex flex-col items-center gap-3 pt-4">
                        <p className="m-0 text-body font-medium text-ink-2">{c.tryTheseTerms}</p>
                        <ul className="m-0 flex list-none flex-wrap justify-center gap-2 p-0">
                            {data.suggestions.map((s) => (
                                <li key={s.id}>
                                    <Link
                                        href={catalogHref(suggestionState(s.id))}
                                        onClick={(event) => {
                                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                                            event.preventDefault();
                                            navigateAll(suggestionState(s.id));
                                        }}
                                        className={chipClass}
                                    >
                                        {s.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : null}
            </div>

            {data.popular.length ? (
                <section aria-labelledby="catalog-popular" className="flex flex-col gap-7 pt-1">
                    <h2 id="catalog-popular" className="m-0 text-h3 text-ink">
                        {c.popularStart}
                    </h2>
                    <ul className="m-0 grid list-none grid-cols-1 gap-7 p-0 sm:grid-cols-2 xl:grid-cols-3">
                        {data.popular.map((course) => (
                            <li key={course.id} className="min-w-0">
                                <CourseCard course={course} className="h-full" />
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </>
    );
}
