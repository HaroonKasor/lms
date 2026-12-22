// Server-only data for /instructors/[id]. Never import from a client file.
//
// GET /api/instructors/[id] (in-process) decides who has a public profile:
// only someone teaching a public course; anyone else answers 404, as does a
// bad id (400). Courses are joined with their public catalogue cards.
import { cache } from 'react';
import { GET as instructorRoute } from '@/app/api/instructors/[id]/route';
import { getPublicCards } from '@/components/catalog/catalogData';

const ORIGIN = 'http://instructor.internal';
export const INSTRUCTOR_ID = /^[1-9]\d{0,9}$/;

/** API instructor + catalogue cards → the profile view model. Pure: exported for tests. */
export function toProfile(body, cards) {
    const byId = new Map(cards.map((card) => [card.id, card]));
    const courses = (body.courses || []).map((course) => {
        const card = byId.get(Number(course.id));
        return card || {
            id: Number(course.id),
            title: course.title,
            description: course.description || '',
            category: null,
            level: course.level,
            format: null,
            free: false,
            instructors: [],
            coverUrl: null,
            estimatedMinutes: course.estimatedMinutes || null,
            enrollmentCount: 0,
        };
    });
    return {
        id: Number(body.id),
        name: String(body.name || ''),
        avatar: typeof body.avatar === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(body.avatar) ? body.avatar : null,
        headline: body.headline || '',
        bio: body.bio || '',
        expertise: Array.isArray(body.expertise) ? body.expertise.filter((x) => typeof x === 'string' && x.trim()).slice(0, 6) : [],
        courseCount: Number(body.courseCount) || courses.length,
        learnerCount: Number(body.learnerCount) || 0,
        courses,
    };
}

/** { notFound: true } | { error } | { data }. Deduped per request (metadata + page). */
export const loadInstructor = cache(async (id) => {
    const raw = String(id ?? '');
    if (!INSTRUCTOR_ID.test(raw)) return { notFound: true };
    try {
        const response = await instructorRoute(new Request(`${ORIGIN}/api/instructors/${raw}`), { params: Promise.resolve({ id: raw }) });
        if (response.status === 404 || response.status === 400) return { notFound: true };
        if (!response.ok) throw Object.assign(new Error('instructor route failed'), { status: response.status });
        const [body, cards] = await Promise.all([response.json(), getPublicCards()]);
        return { data: toProfile(body, cards) };
    } catch (error) {
        console.error('[instructor] load failed', { name: error?.name, code: error?.code, status: error?.status });
        return { error: { code: 'INTERNAL_ERROR' } };
    }
});
