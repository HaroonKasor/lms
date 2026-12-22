// Server-only data for /assessment. Never import from a client file.
//
// The questions come from GET /api/assessments/[slug] (in-process; it never
// sends option points). Scoring and saving stay with the browser calling
// POST /score and POST /results, because only the server may score.
// The page also gets small lookups so the result screen can draw the
// recommended path (course count, duration) and courses (cover, category).
import { cache } from 'react';
import { GET as assessmentRoute } from '@/app/api/assessments/[slug]/route';
import { GET as pathsRoute } from '@/app/api/paths/route';
import { getPublicCards } from '@/components/catalog/catalogData';

const ORIGIN = 'http://assessment.internal';
export const DEFAULT_ASSESSMENT_SLUG = 'office-skills-assessment';
export const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/;

/** Only what the client needs from the public assessment. Pure: exported for tests. */
export function toClientAssessment(body) {
    return {
        slug: String(body.slug),
        title: String(body.title || ''),
        estimatedMinutes: Number(body.estimatedMinutes) || null,
        skills: (body.skills || []).map((skill) => ({ id: Number(skill.id), name: String(skill.name), sortOrder: Number(skill.sortOrder) || 0 })),
        questions: (body.questions || []).map((question) => ({
            id: Number(question.id),
            skillId: Number(question.skillId),
            text: String(question.text),
            options: (question.options || []).map((option) => ({ id: Number(option.id), text: String(option.text) })),
        })),
    };
}

async function lookups() {
    const [cards, pathsResponse] = await Promise.all([getPublicCards(), pathsRoute(new Request(`${ORIGIN}/api/paths`))]);
    const paths = pathsResponse.ok ? await pathsResponse.json() : [];
    const minutesById = new Map(cards.map((card) => [card.id, Number(card.estimatedMinutes) || 0]));
    return {
        // Card fields only; no instructor data is sent to the page.
        cards: cards.map(({ id, title, description, category, level, format, free, coverUrl, estimatedMinutes, enrollmentCount }) => ({
            id, title, description, category, level, format, free, coverUrl, estimatedMinutes, enrollmentCount, instructors: [],
        })),
        paths: paths.map((path) => ({
            id: Number(path.id),
            courseCount: (path.courses || []).length,
            estimatedMinutes: (path.courses || []).reduce((sum, course) => sum + (minutesById.get(Number(course.id)) || 0), 0) || null,
        })),
    };
}

/** { notFound: true } | { error } | { data: { assessment, cards, paths } }. Deduped per request. */
export const loadAssessment = cache(async (slugParam) => {
    const slug = String(slugParam ?? '').toLowerCase();
    if (!SLUG.test(slug)) return { notFound: true };
    try {
        const response = await assessmentRoute(new Request(`${ORIGIN}/api/assessments/${slug}`), { params: Promise.resolve({ slug }) });
        if (response.status === 404) return { notFound: true };
        if (!response.ok) throw Object.assign(new Error('assessment route failed'), { status: response.status });
        const [body, extra] = await Promise.all([response.json(), lookups()]);
        return { data: { assessment: toClientAssessment(body), ...extra } };
    } catch (error) {
        console.error('[assessment] load failed', { name: error?.name, code: error?.code, status: error?.status });
        return { error: { code: 'INTERNAL_ERROR' } };
    }
});
