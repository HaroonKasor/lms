// Server-only: the lesson packages and companion books of a course, for the
// player's lesson panel (Figma L9.1 / L9.3). Never import from a client file.
//
// Reads GET /api/courses/:id/companions (docs/specs/phase6-lesson-packages.md,
// "Course companions for the player"), called in-process with the viewer's
// cookie like the other player reads in ./data.js. No database access here:
// the route decides who may see what (learner enrolment rule, admin and
// course-instructor preview) and returns the learner's own progress.
//
// The body is reduced to an explicit allow-list before it reaches the browser.

import { NextRequest } from 'next/server';
import { GET as getCompanionsRoute } from '@/app/api/courses/[id]/companions/route';

const ORIGIN = 'http://player.internal';
const MAX_ITEMS = 50;

function positiveInt(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function intOrNull(value) {
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
}

const text = (value, max = 200) => String(value ?? '').slice(0, max);
const pageCount = (value) => Math.max(0, Math.min(100_000, intOrNull(value) ?? 0));

function packageProgress(raw, pages) {
    if (!raw || typeof raw !== 'object') return null;
    const current = intOrNull(raw.currentPage);
    const score = raw.score === null || raw.score === undefined ? null : Number(raw.score);
    return {
        currentPage: current && current > 0 ? Math.min(current, Math.max(1, pages)) : 1,
        completed: raw.completed === true,
        score: Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : null,
    };
}

function bookProgress(raw, pages) {
    if (!raw || typeof raw !== 'object') return null;
    const last = intOrNull(raw.lastPage);
    return { lastPage: last && last > 0 ? Math.min(last, Math.max(1, pages)) : null, completed: raw.completed === true };
}

/** API body → { preview, clipsOrder, packages, books } (ids validated, unknown fields dropped). Pure. */
export function sanitizeCompanions(body) {
    const preview = body?.preview === true;
    const list = (value) => (Array.isArray(value) ? value.slice(0, MAX_ITEMS) : []);
    const seen = { packages: new Set(), books: new Set() };
    const packages = [];
    for (const row of list(body?.packages)) {
        const id = positiveInt(row?.id);
        if (!id || seen.packages.has(id)) continue;
        seen.packages.add(id);
        const pages = pageCount(row.pageCount);
        packages.push({
            id,
            title: text(row.title),
            pageCount: pages,
            sectionId: positiveInt(row.sectionId),
            order: intOrNull(row.order),
            progress: preview ? null : packageProgress(row.progress, pages),
        });
    }
    const books = [];
    for (const row of list(body?.books)) {
        const id = positiveInt(row?.id);
        if (!id || seen.books.has(id)) continue;
        seen.books.add(id);
        const pages = pageCount(row.pageCount);
        books.push({
            id,
            title: text(row.title),
            pageCount: pages,
            sectionId: positiveInt(row.sectionId),
            order: intOrNull(row.order),
            progress: preview ? null : bookProgress(row.progress, pages),
        });
    }
    // Section order of the clips themselves, when the API sends it (backend gap: not sent yet).
    return { preview, clipsOrder: intOrNull(body?.clipsOrder), packages, books };
}

/**
 * { status: 'ok', preview, clipsOrder, packages, books } | { status: 'error', ... empty }.
 * The player already let the viewer in, so a 401/403/404 here means "nothing
 * to show" rather than a failure; anything else is an error the panel offers
 * to retry.
 */
export async function loadCompanions(courseId, cookie = '') {
    const empty = { preview: false, clipsOrder: null, packages: [], books: [] };
    if (!Number.isSafeInteger(courseId) || courseId <= 0) return { status: 'ok', ...empty };
    try {
        const response = await getCompanionsRoute(
            new NextRequest(`${ORIGIN}/api/courses/${courseId}/companions`, { headers: cookie ? { cookie } : {} }),
            { params: Promise.resolve({ id: String(courseId) }) },
        );
        if ([401, 403, 404].includes(response.status)) return { status: 'ok', ...empty };
        if (!response.ok) return { status: 'error', ...empty };
        let body = null;
        try {
            body = await response.json();
        } catch {
            body = null;
        }
        if (!body || typeof body !== 'object') return { status: 'error', ...empty };
        return { status: 'ok', ...sanitizeCompanions(body) };
    } catch (error) {
        console.error('[player] companions failed', { courseId, name: error?.name, code: error?.code });
        return { status: 'error', ...empty };
    }
}
