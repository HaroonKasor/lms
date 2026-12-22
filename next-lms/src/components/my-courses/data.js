// Server-only data for /my-courses and the dashboard. Never import this file
// from a client component.
//
// The learner's enrolments come from GET /api/enrollments, called in-process
// with the visitor's own cookie (no HTTP hop, same shape as the contract, the
// route decides whose rows they are: always the session user's).
//
// Round name, cover, media course, level, minutes and clip counts are fields
// of each enrolment item (docs/specs/phase2-learner.md, 2026-11-14); the
// public catalogue only supplies the category fallback.
import { cache } from 'react';
import { headers } from 'next/headers';
import { NextRequest } from 'next/server';
import { GET as getEnrollmentsRoute } from '@/app/api/enrollments/route';
import { getPublicCards } from '@/components/catalog/catalogData';
import { toCourseRow } from './rows';

const ORIGIN = 'http://learner.internal';

/** The visitor's Cookie header, for in-process calls to session routes. */
export async function cookieHeader() {
    try {
        return (await headers()).get('cookie') || '';
    } catch {
        return '';
    }
}

/** A GET request to an in-process route handler, carrying only the cookie. */
export function internalRequest(path, cookie = '') {
    return new NextRequest(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });
}

export async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

const settle = async (promise, fallback, what) => {
    try {
        return await promise;
    } catch (error) {
        console.error(`[my-courses] ${what} failed`, { name: error?.name, code: error?.code });
        return fallback;
    }
};

/**
 * The signed-in learner's courses, one row per course.
 * { status: 'ok', rows, cards } | { status: 'error' }. Deduped per request.
 */
export const loadCourseRows = cache(async () => {
    try {
        const cookie = await cookieHeader();
        const response = await getEnrollmentsRoute(internalRequest('/api/enrollments', cookie));
        if (!response.ok) {
            console.error('[my-courses] enrolments route answered', { status: response.status });
            return { status: 'error' };
        }
        const list = await readJson(response);
        if (!Array.isArray(list)) return { status: 'error' };
        const cards = await settle(getPublicCards(), [], 'catalogue cards');
        const cardsById = new Map(cards.map((card) => [card.id, card]));
        const rows = list.map((item) => toCourseRow(item, cardsById)).filter(Boolean);
        return { status: 'ok', rows, cards };
    } catch (error) {
        console.error('[my-courses] load failed', { name: error?.name, code: error?.code });
        return { status: 'error' };
    }
});
