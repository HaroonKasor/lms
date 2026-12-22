// Server-only help-centre data: the public help GET handlers, called
// in-process with the visitor's IP headers (see public/routeCall.js), so the
// shapes are exactly docs/specs/phase1-public.md and the 120/IP limit holds.
// Never import this file from a client component.
import { cache } from 'react';
import { GET as getCategoriesRoute } from '@/app/api/help/categories/route';
import { GET as getCategoryRoute } from '@/app/api/help/categories/[slug]/route';
import { GET as getArticleRoute } from '@/app/api/help/articles/[slug]/route';
import { GET as getPopularRoute } from '@/app/api/help/popular/route';
import { GET as getSearchRoute } from '@/app/api/help/search/route';
import { callRoute } from '@/components/public/routeCall';

export const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/i;

export class HelpError extends Error {
    constructor(status, retryAfter = null) {
        super(`help route answered ${status}`);
        this.status = status;
        this.retryAfter = retryAfter;
    }
}

async function read(handler, path, params) {
    const result = await callRoute(handler, path, params);
    if (!result.ok) throw new HelpError(result.status, result.retryAfter);
    return result.data;
}

/** { categories: [{slug,title,iconKey,order,articleCount}], manualUrl } */
export const getCategories = cache(async () => read(getCategoriesRoute, '/api/help/categories'));

/** { category, articles: [{slug,title,order,popular,updatedAt}] }, or null when the category does not exist. */
export const getCategory = cache(async (slug) => {
    if (!SLUG_PATTERN.test(String(slug || ''))) return null;
    try {
        return await read(getCategoryRoute, `/api/help/categories/${slug}`, { slug });
    } catch (error) {
        if (error.status === 404) return null;
        throw error;
    }
});

/** One article with its plain-text Markdown body, or null. */
export async function getArticle(slug) {
    try {
        return (await read(getArticleRoute, `/api/help/articles/${slug}`, { slug })).article;
    } catch (error) {
        if (error.status === 404) return null;
        throw error;
    }
}

/** A category with every article body (B13.2 shows answers in place). */
export async function getCategoryWithAnswers(slug) {
    const data = await getCategory(slug);
    if (!data) return null;
    const bodies = await Promise.all(data.articles.map((item) => getArticle(item.slug)));
    return {
        category: data.category,
        articles: data.articles.map((item, i) => ({ ...item, body: bodies[i]?.body || '' })),
    };
}

/**
 * Popular questions with their category, so each links to /help/<category>.
 * The popular endpoint has no category field; it is joined from the category lists.
 */
export async function getPopularWithCategory(categories) {
    const [{ articles }, lists] = await Promise.all([
        read(getPopularRoute, '/api/help/popular'),
        Promise.all(categories.map((c) => getCategory(c.slug))),
    ]);
    const owner = new Map();
    lists.forEach((list) => list?.articles.forEach((a) => owner.set(a.slug, list.category)));
    return articles
        .map((a) => ({ ...a, category: owner.get(a.slug) || null }))
        .filter((a) => a.category);
}

/** { q, items: [{slug,title,snippet,matchStart,matchEnd,category}] } */
export async function searchHelp(q) {
    return read(getSearchRoute, `/api/help/search?q=${encodeURIComponent(q)}`);
}

/** /help/<category>?article=<slug>#<slug> opens that answer in B13.2. */
export function articleHref(categorySlug, articleSlug) {
    return `/help/${encodeURIComponent(categorySlug)}?article=${encodeURIComponent(articleSlug)}#${encodeURIComponent(articleSlug)}`;
}
