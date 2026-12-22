import { NextResponse } from 'next/server';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { listPublicCourses, toCourseCard } from '@/lib/server/public-catalogue';

const levels = new Set(['all', 'beginner', 'intermediate', 'advanced']);
const formats = new Set(['video', 'media', 'exam', 'classroom', 'tincan']);
const sorts = new Set(['popular', 'newest', 'title']);

function rateLimit(request) {
    const rate = takeRateLimitToken({ key: `catalog:${getRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 120 });
    return rate.allowed ? null : codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
}

export async function GET(request) {
    const limited = rateLimit(request); if (limited) return limited;
    const params = new URL(request.url).searchParams;
    const q = String(params.get('q') || '').trim();
    const level = String(params.get('level') || 'all').trim().toLowerCase();
    const format = String(params.get('format') || '').trim().toLowerCase();
    const free = params.get('free');
    const sort = String(params.get('sort') || 'popular').trim().toLowerCase();
    const page = parsePositiveInt(params.get('page'), { fallback: 1, max: 10_000, field: 'page' });
    const pageSize = parsePositiveInt(params.get('pageSize'), { fallback: 12, max: 48, field: 'pageSize' });
    if (q.length > 100 || !levels.has(level) || (format && !formats.has(format)) || !sorts.has(sort) || ![null, 'true', 'false'].includes(free)) return codedError(400, 'INVALID_QUERY', 'Invalid catalogue filters.');
    if (page.error || pageSize.error) return codedError(400, 'INVALID_PAGINATION', 'Invalid page or pageSize.', page.error || pageSize.error);
    // Comma lists inside ?category= count too (QA round 2 F12: '?category=1,…,21' slipped past the cap).
    const categories = [...params.getAll('category'), ...params.getAll('categories')].flatMap((value) => String(value || '').split(',')).map((x) => x.trim()).filter(Boolean);
    if (categories.length > 20) return codedError(400, 'INVALID_QUERY', 'เลือกหมวดหมู่ได้ไม่เกิน 20 หมวด', 'category');
    const categoryKeys = new Set(categories.map((x) => x.toLowerCase()));
    const phrase = q.toLowerCase();
    // Map to the public card first; filtering, sorting, facets and the
    // response all work on cards, so raw rows never reach the serializer.
    let cards;
    try { cards = (await listPublicCourses()).map(toCourseCard); } catch { return codedError(500, 'INTERNAL_ERROR', 'The catalogue is temporarily unavailable.'); }
    const filtered = cards.filter((card) => {
        const haystack = [card.title, card.description, ...card.instructors.map((x) => x.name)].join(' ').toLowerCase();
        return (!phrase || haystack.includes(phrase)) && (level === 'all' || card.level === level)
            && (!format || card.format === format) && (free === null || card.free === (free === 'true'))
            && (!categoryKeys.size || categoryKeys.has(String(card.category?.id)) || categoryKeys.has(String(card.category?.slug || '').toLowerCase()));
    });
    filtered.sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'th') : sort === 'newest' ? b.id - a.id : b.enrollmentCount - a.enrollmentCount || b.id - a.id);
    const categoryFacets = new Map(); const levelFacets = new Map(); const formatFacets = new Map();
    for (const card of filtered) {
        if (card.category) categoryFacets.set(card.category.id, { id: card.category.id, name: card.category.name, count: (categoryFacets.get(card.category.id)?.count || 0) + 1 });
        levelFacets.set(card.level, { id: card.level, count: (levelFacets.get(card.level)?.count || 0) + 1 });
        formatFacets.set(card.format, { id: card.format, count: (formatFacets.get(card.format)?.count || 0) + 1 });
    }
    const start = (page.value - 1) * pageSize.value;
    return NextResponse.json({ items: filtered.slice(start, start + pageSize.value), page: page.value, pageSize: pageSize.value, total: filtered.length, facets: { categories: [...categoryFacets.values()], levels: [...levelFacets.values()], formats: [...formatFacets.values()], free: [{ id: 'true', count: filtered.length }] } });
}
