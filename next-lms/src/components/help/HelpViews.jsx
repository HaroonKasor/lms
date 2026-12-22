import { Suspense } from 'react';
import Link from 'next/link';
import { ChevronLeft, Minus, Plus } from 'lucide-react';
import { EmptyState, Markdown, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { colorTransition, focusRing } from '@/components/ui/cx';
import SectionError from '@/components/landing/SectionError';
import { CONTAINER } from '@/components/landing/parts';
import HelpSearchField from './HelpSearchField';
import { CategoryTiles, Highlighted, QuestionRow, StillStuck } from './HelpParts';
import AskAssistantButton from './AskAssistantButton';
import { articleHref, getCategories, getPopularWithCategory, searchHelp } from './helpData';
import { contactHrefFor, helpStrings as s } from './strings';

function errorTitle(error) {
    return error?.status === 429 ? s.rateLimited : s.loadFailed;
}

export function BackLink() {
    return (
        <Link href="/help" className={cx('inline-flex min-h-11 w-fit items-center gap-1 rounded-tag text-body font-medium text-brand-strong ui-hover:text-ink sm:min-h-0', colorTransition, focusRing)}>
            <ChevronLeft aria-hidden="true" size={16} />
            {s.back}
        </Link>
    );
}

/* ------------------------------------------------------------------ */
/* B13.1 home                                                          */
/* ------------------------------------------------------------------ */

export function HelpHomeView() {
    return (
        <>
            <section aria-labelledby="help-title" className="bg-subtle">
                <div className={cx(CONTAINER, 'flex flex-col items-center gap-7 py-12 sm:py-[72px]')}>
                    <h1 id="help-title" className="m-0 text-center text-[32px] font-semibold leading-[48px] tracking-[-0.01em] text-ink sm:text-[48px] sm:leading-[60px]">
                        {s.homeTitle}
                    </h1>
                    <HelpSearchField live size="lg" className="max-w-[720px]" />
                </div>
            </section>
            <Suspense fallback={<HomeSkeleton />}>
                <HelpHomeContent />
            </Suspense>
        </>
    );
}

export async function HelpHomeContent() {
    let categories;
    let manualUrl;
    let popular;
    try {
        ({ categories, manualUrl } = await getCategories());
        popular = await getPopularWithCategory(categories);
    } catch (error) {
        console.error('[help] home failed', { status: error?.status });
        return (
            <div className={cx(CONTAINER, 'py-16')}>
                <SectionError title={errorTitle(error)} />
            </div>
        );
    }
    return (
        <>
            <section aria-labelledby="help-categories" className={cx(CONTAINER, 'flex flex-col gap-7 pt-12 sm:pt-[72px]')}>
                <h2 id="help-categories" className="m-0 text-h2 text-ink sm:text-h1">
                    {s.categories}
                </h2>
                {categories.length ? <CategoryTiles categories={categories} /> : <EmptyState title={s.emptyCategories} />}
            </section>
            <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-12 sm:pb-24 sm:pt-[72px] lg:flex-row lg:items-start lg:gap-14')}>
                <section aria-labelledby="help-popular" className="flex min-w-0 flex-1 flex-col gap-5">
                    <h2 id="help-popular" className="m-0 text-h2 text-ink sm:text-h1">
                        {s.popular}
                    </h2>
                    {popular.length ? (
                        <ul className="m-0 list-none border-t border-line p-0">
                            {popular.map((item) => (
                                <QuestionRow key={item.slug} href={articleHref(item.category.slug, item.slug)} title={item.title} category={item.category.title} />
                            ))}
                        </ul>
                    ) : (
                        <EmptyState title={s.emptyPopular} />
                    )}
                </section>
                <StillStuck manualUrl={manualUrl} className="lg:w-[384px] lg:shrink-0" />
            </div>
        </>
    );
}

function HomeSkeleton() {
    return (
        <div aria-busy="true" className={cx(CONTAINER, 'flex flex-col gap-7 py-12 sm:py-[72px]')}>
            <span className="sr-only">{s.loading}</span>
            <Skeleton width={160} height={32} />
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} height={134} rounded="rounded-control" className={i > 1 ? 'max-sm:hidden' : undefined} />
                ))}
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* B13.3 results / B13.3b none                                         */
/* ------------------------------------------------------------------ */

export function HelpResultsView({ q }) {
    return (
        <Suspense key={q} fallback={<ResultsSkeleton q={q} />}>
            <HelpResults q={q} />
        </Suspense>
    );
}

function ResultsBand({ q, children }) {
    return (
        <section aria-labelledby="help-results-title" className="bg-subtle">
            <div className={cx(CONTAINER, 'flex flex-col gap-6 py-8 sm:py-12')}>
                <BackLink />
                <HelpSearchField live initialQuery={q} className="max-w-[708px]" />
                {children}
            </div>
        </section>
    );
}

export async function HelpResults({ q }) {
    if (q.length < 2) {
        return (
            <ResultsBand q={q}>
                <h1 id="help-results-title" className="m-0 text-h2 text-ink">
                    {s.queryTooShort}
                </h1>
            </ResultsBand>
        );
    }
    let data;
    try {
        data = await searchHelp(q);
    } catch (error) {
        console.error('[help] search failed', { status: error?.status });
        return (
            <>
                <ResultsBand q={q}>
                    <h1 id="help-results-title" className="sr-only">
                        {s.searchFailed}
                    </h1>
                </ResultsBand>
                <div className={cx(CONTAINER, 'py-12')}>
                    <SectionError title={error?.status === 429 ? s.rateLimited : s.searchFailed} />
                </div>
            </>
        );
    }
    const items = Array.isArray(data?.items) ? data.items : [];
    if (!items.length) {
        return (
            <>
                <ResultsBand q={q}>
                    <h1 id="help-results-title" className="m-0 break-words text-h2 text-ink" role="status">
                        {s.resultsNone(q)}
                    </h1>
                </ResultsBand>
                <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-10 sm:pb-24')}>
                    <div className="flex flex-wrap gap-3">
                        <AskAssistantButton />
                        <Link href="/contact" className={cx(buttonLikeSecondary)}>
                            {s.contact}
                        </Link>
                    </div>
                    <Suspense fallback={<Skeleton height={300} rounded="rounded-control" />}>
                        <BrowseCategories />
                    </Suspense>
                </div>
            </>
        );
    }
    return (
        <>
            <ResultsBand q={q}>
                <h1 id="help-results-title" className="m-0 break-words text-h2 text-ink" role="status">
                    {s.resultsFound(items.length, q)}
                </h1>
            </ResultsBand>
            <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-4 sm:pb-24 lg:flex-row lg:items-start lg:gap-14')}>
                <ul className="m-0 min-w-0 flex-1 list-none p-0">
                    {items.map((item) => (
                        <li key={item.slug} className="border-b border-line py-6">
                            <Link href={articleHref(item.category.slug, item.slug)} className={cx('group flex flex-col gap-2 rounded-tag', focusRing)}>
                                <span className="w-fit rounded-pill bg-brand-soft px-2.5 py-0.5 text-caption font-medium text-brand-strong">{item.category.title}</span>
                                <span className="text-h4 text-ink group-hover:underline">
                                    <Highlighted text={item.title} query={q} markClassName="bg-transparent text-brand-strong" />
                                </span>
                                <span className="break-words text-body text-ink-2">
                                    <Highlighted text={item.snippet} query={q} />
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
                <StillStuck className="lg:mt-4 lg:w-[378px] lg:shrink-0" />
            </div>
        </>
    );
}

const buttonLikeSecondary = 'relative inline-flex h-11 shrink-0 items-center justify-center rounded-pill border border-line bg-surface px-5 text-body-lg font-medium text-ink transition-colors duration-150 motion-reduce:transition-none ui-hover:bg-hover outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus';

async function BrowseCategories() {
    let categories;
    try {
        ({ categories } = await getCategories());
    } catch (error) {
        return <SectionError title={errorTitle(error)} />;
    }
    return (
        <section aria-labelledby="help-browse" className="flex flex-col gap-7">
            <h2 id="help-browse" className="m-0 text-h2 text-ink sm:text-h1">
                {s.browseCategories}
            </h2>
            {categories.length ? <CategoryTiles categories={categories} /> : <EmptyState title={s.emptyCategories} />}
        </section>
    );
}

function ResultsSkeleton({ q }) {
    return (
        <>
            <ResultsBand q={q}>
                <h1 id="help-results-title" className="sr-only">
                    {s.searching}
                </h1>
                <Skeleton width={320} height={32} />
            </ResultsBand>
            <div aria-busy="true" className={cx(CONTAINER, 'flex flex-col pb-16 pt-4')}>
                {[0, 1, 2].map((i) => (
                    <div key={i} className="flex flex-col gap-2.5 border-b border-line py-6 lg:max-w-[750px]">
                        <Skeleton width={72} height={20} rounded="rounded-pill" />
                        <Skeleton width="60%" height={20} />
                        <Skeleton width="95%" />
                    </div>
                ))}
            </div>
        </>
    );
}

/* ------------------------------------------------------------------ */
/* B13.2 category                                                      */
/* ------------------------------------------------------------------ */

export function CategoryNav({ categories, active }) {
    return (
        <nav aria-labelledby="help-nav-label" className="flex flex-col gap-3">
            <p id="help-nav-label" className="m-0 text-caption text-ink-3">
                {s.categories}
            </p>
            <ul className="m-0 flex list-none flex-col border-l border-line p-0">
                {categories.map((c) => {
                    const current = c.slug === active;
                    return (
                        <li key={c.slug}>
                            <Link
                                href={`/help/${encodeURIComponent(c.slug)}`}
                                aria-current={current ? 'page' : undefined}
                                className={cx(
                                    '-ml-px flex min-h-10 items-center border-l-2 px-4 text-body',
                                    colorTransition,
                                    'outline-none ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                                    current ? 'border-brand bg-brand-soft font-medium text-brand-strong' : 'border-transparent text-ink-2 ui-hover:text-ink',
                                )}
                            >
                                {c.title}
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}

export function AnswerList({ articles, openSlug, contactHref }) {
    if (!articles.length) return <EmptyState title={s.emptyArticles} />;
    const open = articles.some((a) => a.slug === openSlug) ? openSlug : articles[0].slug;
    return (
        <div className="flex flex-col gap-10">
            <div className="border-t border-line">
                {articles.map((article) => (
                    <details key={article.slug} id={article.slug} open={article.slug === open} className="group scroll-mt-24 border-b border-line">
                        <summary className={cx('flex cursor-pointer list-none items-center gap-4 py-5 text-h4 text-ink [&::-webkit-details-marker]:hidden', 'rounded-tag outline-none ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus')}>
                            <span className="min-w-0 flex-1">{article.title}</span>
                            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-pill bg-muted text-ink group-open:bg-brand group-open:text-on-brand">
                                <Plus size={16} className="group-open:hidden" />
                                <Minus size={16} className="hidden group-open:block" />
                            </span>
                        </summary>
                        <div className="pb-5 [&>div]:text-body-lg">
                            {/* Plain-text Markdown from the API through the shared safe renderer (no raw HTML). */}
                            <Markdown source={article.body} />
                        </div>
                    </details>
                ))}
            </div>
            <StillStuck layout="row" contactHref={contactHref} />
        </div>
    );
}

export { contactHrefFor };
