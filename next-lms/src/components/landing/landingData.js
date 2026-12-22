// Server-only data for the landing page. Every loader reads the same public
// sources the public APIs use, in-process (no HTTP hop, no shared-IP rate
// limit): the catalogue through src/lib/server/public-catalogue.js, and the
// paths / instructor / review contracts by calling their GET route handlers
// directly, so the shapes stay exactly the documented API responses.
// Never import this file from a client component.
import { cache } from 'react';
import { listPublicCourses, toCourseCard } from '@/lib/server/public-catalogue';
import { GET as getPathsRoute } from '@/app/api/paths/route';
import { GET as getInstructorRoute } from '@/app/api/instructors/[id]/route';
import { GET as getReviewsRoute } from '@/app/api/course-reviews/route';

const ORIGIN = 'http://landing.internal';
export const MAX_CATEGORY_TABS = 5;
export const COURSES_PER_TAB = 8;
export const MAX_PATH_TABS = 3;
export const MAX_INSTRUCTORS = 4;
export const MAX_QUOTES = 3;
const REVIEW_CANDIDATES = 5;

async function readRoute(responsePromise) {
    const response = await responsePromise;
    if (!response.ok) {
        const error = new Error(`landing data: route answered ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

const byPopularity = (a, b) => (b.enrollmentCount || 0) - (a.enrollmentCount || 0) || b.id - a.id;

/** Public course cards, same rows and mapping as GET /api/catalog/courses. Deduped per request. */
export const getCourseCards = cache(async () => (await listPublicCourses()).map(toCourseCard));

/** Published paths with their public courses, same as GET /api/paths. */
export const getPaths = cache(async () => readRoute(getPathsRoute(new Request(`${ORIGIN}/api/paths`))));

/**
 * "ทั้งหมด" plus the biggest categories (by public course count), each with
 * its most popular courses. Pure: exported for tests.
 */
export function buildCourseTabs(cards) {
    const sorted = [...cards].sort(byPopularity);
    const counts = new Map();
    for (const card of sorted) {
        if (!card.category) continue;
        const entry = counts.get(card.category.id) || { id: card.category.id, name: card.category.name, count: 0 };
        entry.count += 1;
        counts.set(card.category.id, entry);
    }
    const categories = [...counts.values()]
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'))
        .slice(0, MAX_CATEGORY_TABS);
    return [
        { id: 'all', courses: sorted.slice(0, COURSES_PER_TAB) },
        ...categories.map((category) => ({
            id: String(category.id),
            name: category.name,
            courses: sorted.filter((card) => card.category?.id === category.id).slice(0, COURSES_PER_TAB),
        })),
    ];
}

/** Joins each path's course list with the catalogue cards (cover, minutes). Pure. */
export function buildPathViews(paths, cards, limit = MAX_PATH_TABS) {
    const byId = new Map(cards.map((card) => [card.id, card]));
    return (Array.isArray(paths) ? paths : [])
        .map((path) => {
            const courses = (path.courses || []).map((course) => {
                const card = byId.get(Number(course.id));
                return {
                    id: Number(course.id),
                    title: card?.title || course.title,
                    coverUrl: card?.coverUrl || null,
                    estimatedMinutes: card?.estimatedMinutes || null,
                };
            });
            return {
                id: Number(path.id),
                title: path.title,
                level: path.level || null,
                outcomeLine: path.outcomeLine || null,
                hasCertificate: Boolean(path.hasCertificate),
                courses,
                totalMinutes: courses.reduce((sum, course) => sum + (Number(course.estimatedMinutes) || 0), 0),
            };
        })
        .filter((path) => path.courses.length > 0)
        .slice(0, limit);
}

/** Instructors of public courses, most courses first, with category names as fallback tags. Pure. */
export function aggregateInstructors(cards, limit = MAX_INSTRUCTORS) {
    const map = new Map();
    for (const card of cards) {
        for (const person of card.instructors || []) {
            const entry = map.get(person.id) || { id: person.id, name: person.name, courseCount: 0, categories: [] };
            entry.courseCount += 1;
            const category = card.category?.name;
            if (category && !entry.categories.includes(category)) entry.categories.push(category);
            map.set(person.id, entry);
        }
    }
    return [...map.values()]
        .sort((a, b) => b.courseCount - a.courseCount || a.name.localeCompare(b.name, 'th'))
        .slice(0, limit);
}

/** Top instructors with their public profile line (headline, expertise) when the profile loads. */
export async function getInstructorCards() {
    const people = aggregateInstructors(await getCourseCards());
    return Promise.all(
        people.map(async (person) => {
            try {
                const profile = await readRoute(
                    getInstructorRoute(new Request(`${ORIGIN}/api/instructors/${person.id}`), { params: Promise.resolve({ id: String(person.id) }) }),
                );
                const expertise = Array.isArray(profile.expertise) ? profile.expertise.filter((x) => typeof x === 'string' && x.trim()) : [];
                return {
                    id: person.id,
                    name: profile.name || person.name,
                    avatarUrl: typeof profile.avatar === 'string' && profile.avatar ? profile.avatar : null,
                    headline: profile.headline || null,
                    tags: (expertise.length ? expertise : person.categories).slice(0, 3),
                    courseCount: person.courseCount,
                };
            } catch {
                // The card still has real data without the profile line.
                return { id: person.id, name: person.name, headline: null, tags: person.categories.slice(0, 3), courseCount: person.courseCount };
            }
        }),
    );
}

/** Pick the quotes: written comments only, best rated first (the API sorts). Pure. */
export function pickQuotes(items, limit = MAX_QUOTES) {
    return (Array.isArray(items) ? items : [])
        .filter((item) => typeof item.comment === 'string' && item.comment.trim())
        .slice(0, limit)
        .map((item) => ({ id: item.id, rating: item.rating, comment: item.comment.trim(), name: item.reviewer?.name || '', avatarUrl: item.reviewer?.avatarUrl || null }));
}

/**
 * Real public reviews for the landing: among the most popular courses, the
 * one with the most reviews, its summary, and its best written comments.
 * Returns { course, summary, quotes, openCourses } (course null when nobody has reviewed yet).
 */
export async function getReviewHighlight() {
    const cards = await getCourseCards();
    const candidates = [...cards].sort(byPopularity).slice(0, REVIEW_CANDIDATES);
    const results = await Promise.all(
        candidates.map(async (card) => {
            const data = await readRoute(getReviewsRoute(new Request(`${ORIGIN}/api/course-reviews?courseId=${card.id}&sort=highest&pageSize=20`)));
            return { card, data };
        }),
    );
    const best = results
        .filter((r) => Number(r.data?.summary?.count) > 0)
        .sort((a, b) => b.data.summary.count - a.data.summary.count)[0];
    if (!best) return { course: null, summary: null, quotes: [], openCourses: cards.length };
    return {
        course: { id: best.card.id, title: best.card.title },
        summary: { count: Number(best.data.summary.count), average: Number(best.data.summary.average) },
        quotes: pickQuotes(best.data.items),
        openCourses: cards.length,
    };
}

/**
 * Data for the idle AI-answer preview: the first published path (its real
 * goal line and courses); without a path, the most popular courses.
 */
export async function getFinderPreview() {
    const cards = await getCourseCards();
    const [path] = buildPathViews(await getPaths(), cards, 1);
    if (path) {
        return {
            question: path.outcomeLine || path.title,
            pathId: path.id,
            courses: path.courses.slice(0, 3),
            totalCount: path.courses.length,
            totalMinutes: path.totalMinutes,
            certificate: path.hasCertificate,
        };
    }
    const popular = [...cards].sort(byPopularity).slice(0, 3);
    if (!popular.length) return null;
    return {
        question: null,
        pathId: null,
        courses: popular.map((c) => ({ id: c.id, title: c.title, coverUrl: c.coverUrl, estimatedMinutes: c.estimatedMinutes })),
        totalCount: popular.length,
        totalMinutes: popular.reduce((sum, c) => sum + (Number(c.estimatedMinutes) || 0), 0),
        certificate: false,
    };
}
