import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import HomeFloatingChatbot from '@/components/ui/HomeFloatingChatbot';
import { EmptyState, cx } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import SectionError from '@/components/landing/SectionError';
import { CONTAINER } from '@/components/landing/parts';
import HelpSearchField from '@/components/help/HelpSearchField';
import { AnswerList, BackLink, CategoryNav } from '@/components/help/HelpViews';
import { SLUG_PATTERN, getCategories, getCategory, getCategoryWithAnswers } from '@/components/help/helpData';
import { contactHrefFor, helpStrings as s } from '@/components/help/strings';

export async function generateMetadata({ params }) {
    const { category } = await params;
    try {
        const data = SLUG_PATTERN.test(category) ? await getCategory(category) : null;
        return { title: data ? `${data.category.title} · ${s.metaTitle}` : s.metaTitle };
    } catch {
        return { title: s.metaTitle };
    }
}

/** B13.2: one category, every answer in place; ?article=<slug> opens that one. */
export default async function HelpCategoryPage({ params, searchParams }) {
    const { category: slug } = await params;
    const { article } = await searchParams;
    if (!SLUG_PATTERN.test(String(slug || ''))) notFound();

    let data;
    try {
        data = await getCategoryWithAnswers(slug);
    } catch (error) {
        console.error('[help] category failed', { status: error?.status });
        data = { failed: true, status: error?.status };
    }
    if (!data) notFound();

    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            <div className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-8 sm:pb-24 sm:pt-10')}>
                <div className="flex flex-col gap-2">
                    <BackLink />
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <h1 className="m-0 text-[32px] font-semibold leading-[48px] tracking-[-0.01em] text-ink sm:text-[48px] sm:leading-[60px]">{data.failed ? s.back : data.category.title}</h1>
                        <HelpSearchField placeholder={s.searchPlaceholderShort} className="lg:max-w-[354px]" />
                    </div>
                </div>
                <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-20">
                    <div className="hidden lg:sticky lg:top-24 lg:block lg:w-[276px] lg:shrink-0">
                        <Suspense fallback={<Skeleton height={240} rounded="rounded-control-sm" />}>
                            <Nav active={slug} />
                        </Suspense>
                    </div>
                    <div className="min-w-0 flex-1">
                        {data.failed ? (
                            <SectionError title={data.status === 429 ? s.rateLimited : s.loadFailed} />
                        ) : (
                            <AnswerList articles={data.articles} openSlug={typeof article === 'string' ? article : null} contactHref={contactHrefFor(slug)} />
                        )}
                    </div>
                </div>
            </div>
            <HomeFloatingChatbot launcher="fab" />
        </PublicShell>
    );
}

async function Nav({ active }) {
    let categories;
    try {
        ({ categories } = await getCategories());
    } catch {
        return null; // The answers still render; the side list is navigation only.
    }
    return categories.length ? <CategoryNav categories={categories} active={active} /> : <EmptyState title={s.emptyCategories} />;
}
