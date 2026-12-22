// Server-only data for /courses. Never import this file from a client component.
//
// The rows come from the same helpers GET /api/catalog/courses uses
// (listPublicCourses + toCourseCard), in-process: no HTTP hop and no shared
// per-IP API token spent on every server render. The filter and sort rules
// below mirror src/app/api/catalog/courses/route.js exactly, and
// catalogData.test.js proves the two return the same items.
//
// One difference on purpose: facet counts are "disjunctive" (each group is
// counted with every other filter applied but not its own), so the level
// list still shows the other levels after one is picked.
import { cache } from 'react';
import { listPublicCourses, toCourseCard } from '@/lib/server/public-catalogue';
import { FORMATS, LEVELS, PAGE_SIZE } from './query';

export const POPULAR_COUNT = 3;
export const SUGGESTION_COUNT = 4;

/** Public course cards for this request (deduped per render). */
export const getPublicCards = cache(async () => (await listPublicCourses()).map(toCourseCard));

const byPopularity = (a, b) => b.enrollmentCount - a.enrollmentCount || b.id - a.id;

/** Same order rules as the API route. */
export function sortCards(cards, sort) {
    const list = [...cards];
    list.sort((a, b) => {
        if (sort === 'title') return a.title.localeCompare(b.title, 'th');
        if (sort === 'newest') return b.id - a.id;
        return byPopularity(a, b);
    });
    return list;
}

/** Category list of the whole public catalogue, keyed by id. */
export function catalogueCategories(cards) {
    const map = new Map();
    for (const card of cards) {
        if (!card.category) continue;
        const entry = map.get(card.category.id) || { id: card.category.id, name: card.category.name, slug: card.category.slug || '', total: 0 };
        entry.total += 1;
        map.set(card.category.id, entry);
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'th'));
}

/**
 * URL tokens (ids or slugs, any case) → known category ids as strings.
 * Unknown tokens are dropped, so a stale link never filters to nothing.
 */
export function resolveCategoryTokens(tokens, categories) {
    const ids = [];
    for (const raw of tokens || []) {
        const token = String(raw).trim().toLowerCase();
        const hit = categories.find((cat) => String(cat.id) === token || (cat.slug && cat.slug.toLowerCase() === token));
        if (hit && !ids.includes(String(hit.id))) ids.push(String(hit.id));
    }
    return ids;
}

/** API route filter, field by field. `skip` leaves one group out (facets). */
export function filterCards(cards, query, skip = null) {
    const phrase = String(query.q || '').toLowerCase();
    const categoryKeys = new Set((query.categories || []).map((x) => String(x).toLowerCase()));
    return cards.filter((card) => {
        if (phrase) {
            const haystack = [card.title, card.description, ...card.instructors.map((x) => x.name)].join(' ').toLowerCase();
            if (!haystack.includes(phrase)) return false;
        }
        if (skip !== 'level' && query.level && card.level !== query.level) return false;
        if (skip !== 'format' && query.format && card.format !== query.format) return false;
        if (skip !== 'free' && query.free && card.free !== true) return false;
        if (skip !== 'category' && categoryKeys.size
            && !categoryKeys.has(String(card.category?.id)) && !categoryKeys.has(String(card.category?.slug || '').toLowerCase())) return false;
        return true;
    });
}

function countBy(cards, pick) {
    const counts = new Map();
    for (const card of cards) {
        const key = pick(card);
        if (key === null || key === undefined) continue;
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
}

/**
 * Everything the catalogue view needs, from the cards and a parsed query.
 * Pure: exported for tests.
 */
export function buildCatalog(cards, parsed, { pageSize = PAGE_SIZE } = {}) {
    const categories = catalogueCategories(cards);
    const query = { ...parsed, categories: resolveCategoryTokens(parsed.categories, categories) };

    const matched = sortCards(filterCards(cards, query), query.sort);
    const total = matched.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(query.page, pageCount);
    const items = matched.slice((page - 1) * pageSize, page * pageSize);

    const byCategory = countBy(filterCards(cards, query, 'category'), (card) => card.category?.id ?? null);
    const levelBase = filterCards(cards, query, 'level');
    const byLevel = countBy(levelBase, (card) => card.level);
    const formatBase = filterCards(cards, query, 'format');
    const byFormat = countBy(formatBase, (card) => card.format);
    const presentFormats = new Set(cards.map((card) => card.format));

    return {
        query: { ...query, page },
        items,
        total,
        page,
        pageSize,
        pageCount,
        catalogueSize: cards.length,
        facets: {
            categories: categories.map((cat) => ({ id: String(cat.id), name: cat.name, count: byCategory.get(cat.id) || 0 })),
            levelTotal: levelBase.length,
            levels: LEVELS.map((id) => ({ id, count: byLevel.get(id) || 0 })),
            formatTotal: formatBase.length,
            formats: FORMATS.filter((id) => presentFormats.has(id) || id === query.format).map((id) => ({ id, count: byFormat.get(id) || 0 })),
            freeCount: filterCards(cards, query, 'free').filter((card) => card.free === true).length,
        },
        // Only used by the filtered-empty state (B1.1b).
        popular: total === 0 ? sortCards(cards, 'popular').slice(0, POPULAR_COUNT) : [],
        suggestions: total === 0 ? categories.slice(0, SUGGESTION_COUNT).map((cat) => ({ id: String(cat.id), name: cat.name })) : [],
    };
}

/** Loads and builds; failures come back as `{ error }` for the error state. */
export async function loadCatalog(parsed) {
    try {
        return { data: buildCatalog(await getPublicCards(), parsed) };
    } catch (error) {
        // Log the kind of failure only: no query text, no stack in the response.
        console.error('[catalog] load failed', { name: error?.name, code: error?.code });
        return { error: { code: 'INTERNAL_ERROR' } };
    }
}
