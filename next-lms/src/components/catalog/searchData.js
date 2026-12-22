// Server-only data for /search. Never import this file from a client component.
//
// Results come from GET /api/search itself, called in-process with the
// visitor's forwarded-IP headers, so the response is exactly the documented
// contract and the route's own per-IP rate limit (60/10 min) still applies.
// Path hits are joined with GET /api/paths (also in-process) for the course
// count PathCard shows; that route has no per-IP limit.
import { headers } from 'next/headers';
import { GET as searchRoute } from '@/app/api/search/route';
import { GET as pathsRoute } from '@/app/api/paths/route';
import { listPublicCourses } from '@/lib/server/public-catalogue';
import { toPublicUser } from '@/lib/server/public-user';
import { normaliseError } from '@/lib/client/apiFetch';
import { getPublicCards, catalogueCategories } from './catalogData';
import { SEARCH_Q_MIN } from './query';
import { c } from './strings';

const ORIGIN = 'http://search.internal';
const FORWARDED = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip'];
export const MAX_INSTRUCTORS_LIST = 48;
export const SUGGESTION_COUNT = 3;

async function forwardedHeaders() {
    const incoming = await headers();
    const out = new Headers({ accept: 'application/json' });
    for (const name of FORWARDED) {
        const value = incoming.get(name);
        if (value) out.set(name, value.slice(0, 200));
    }
    return out;
}

/** Coded API error → Thai text (backend English is translated here, §7). */
export function searchErrorFrom(status, body) {
    const normalised = normaliseError(status, body);
    return { code: normalised.code, message: c.errors[normalised.code] || normalised.message };
}

/** Search path hit + /api/paths row → the PathCard shape. Pure: exported for tests. */
export function toPathCard(hit, full) {
    return {
        id: hit.id,
        title: hit.title,
        summary: full?.outcomeLine || hit.description || '',
        level: hit.level,
        courseCount: Array.isArray(full?.courses) ? full.courses.length : 0,
    };
}

async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

/** Category names of the public catalogue, as "try this" chips (B10.2). */
async function categorySuggestions() {
    try {
        return catalogueCategories(await getPublicCards()).slice(0, SUGGESTION_COUNT).map((cat) => ({ id: String(cat.id), name: cat.name }));
    } catch {
        return [];
    }
}

/**
 * Every instructor with a public course, for `/search?type=instructors`
 * without a query (the landing page links there as "ดูผู้สอนทั้งหมด").
 */
async function listAllInstructors() {
    const people = new Map();
    for (const course of await listPublicCourses()) {
        for (const item of course.course_instructors || []) {
            const person = toPublicUser(item?.organization_users?.users);
            if (person && !people.has(person.id)) people.set(person.id, person);
        }
    }
    return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'th')).slice(0, MAX_INSTRUCTORS_LIST);
}

/**
 * Result kinds:
 *   { kind: 'prompt' }              no query yet
 *   { kind: 'short' }               1 character
 *   { kind: 'instructors', items }  browse all instructors (no query)
 *   { kind: 'results', data }       API payload (+ PathCard rows)
 *   { kind: 'error', error }        coded error, Thai message
 */
export async function loadSearch({ q, type }) {
    if (!q) {
        if (type !== 'instructors') return { kind: 'prompt' };
        try {
            return { kind: 'instructors', items: await listAllInstructors() };
        } catch (error) {
            console.error('[search] instructors failed', { name: error?.name, code: error?.code });
            return { kind: 'error', error: searchErrorFrom(500, null) };
        }
    }
    if (q.length < SEARCH_Q_MIN) return { kind: 'short' };

    try {
        const params = new URLSearchParams({ q, type });
        const response = await searchRoute(new Request(`${ORIGIN}/api/search?${params}`, { headers: await forwardedHeaders() }));
        const body = await readJson(response);
        if (!response.ok || !body) return { kind: 'error', error: searchErrorFrom(response.status, body) };

        let paths = [];
        if (body.paths?.length) {
            const pathsResponse = await pathsRoute(new Request(`${ORIGIN}/api/paths`));
            const all = pathsResponse.ok ? await readJson(pathsResponse) : null;
            if (!Array.isArray(all)) return { kind: 'error', error: searchErrorFrom(500, null) };
            const byId = new Map(all.map((row) => [Number(row.id), row]));
            paths = body.paths.map((hit) => toPathCard(hit, byId.get(Number(hit.id))));
        }

        const total = (body.counts?.courses || 0) + (body.counts?.paths || 0) + (body.counts?.instructors || 0);
        const suggestions = total === 0 ? await categorySuggestions() : [];
        return {
            kind: 'results',
            data: {
                q: body.q,
                type: body.type,
                counts: { courses: body.counts?.courses || 0, paths: body.counts?.paths || 0, instructors: body.counts?.instructors || 0 },
                total,
                courses: body.courses || [],
                paths,
                instructors: body.instructors || [],
                suggestions,
            },
        };
    } catch (error) {
        console.error('[search] load failed', { name: error?.name, code: error?.code });
        return { kind: 'error', error: searchErrorFrom(500, null) };
    }
}
