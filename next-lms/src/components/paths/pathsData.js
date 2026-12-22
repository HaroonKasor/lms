// Server-only data for /paths and /paths/[id]. Never import from a client file.
//
// Paths come from GET /api/paths and GET /api/paths/[id] (called in-process,
// so the response is the documented contract; those routes only return
// published paths and public courses). Each course is joined with its public
// catalogue card for category, cover and duration. The learner's own progress
// is a read of their path row and enrolments for the path's courses.
import { cache } from 'react';
import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { GET as pathsRoute } from '@/app/api/paths/route';
import { GET as pathRoute } from '@/app/api/paths/[id]/route';
import { getPublicCards } from '@/components/catalog/catalogData';
import { p } from './strings';

const ORIGIN = 'http://paths.internal';
export const PATH_ID = /^[1-9]\d{0,9}$/;

async function readRoute(response) {
    if (!response.ok) {
        const error = new Error(`paths: route answered ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/** API course row + catalogue card → the row the path views use. */
function joinCourse(course, cardsById) {
    const card = cardsById.get(Number(course.id));
    return {
        id: Number(course.id),
        title: card?.title || course.title,
        level: card?.level || course.level,
        category: card?.category || null,
        coverUrl: card?.coverUrl || null,
        estimatedMinutes: card?.estimatedMinutes || null,
        enrollmentCount: card?.enrollmentCount || 0,
        isRequired: course.isRequired !== false,
    };
}

/** The category most of the path's courses share (ties: the earliest course). */
export function pathCategory(courses) {
    const counts = new Map();
    for (const course of courses) {
        if (!course.category) continue;
        const entry = counts.get(course.category.id) || { category: course.category, count: 0 };
        entry.count += 1;
        counts.set(course.category.id, entry);
    }
    let best = null;
    for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
    return best ? { id: best.category.id, name: best.category.name } : null;
}

/** One API path → the PathCard / detail shape. Pure: exported for tests. */
export function summarizePath(path, cardsById) {
    const courses = (path.courses || []).map((course) => joinCourse(course, cardsById));
    const minutes = courses.reduce((sum, course) => sum + (Number(course.estimatedMinutes) || 0), 0);
    return {
        id: Number(path.id),
        title: path.title,
        description: path.description || '',
        outcomeLine: path.outcomeLine || '',
        summary: path.audience ? p.audience(path.audience) : '',
        level: path.level || null,
        coverPath: path.coverPath || null,
        hasCertificate: Boolean(path.hasCertificate),
        courseCount: courses.length,
        estimatedMinutes: minutes || null,
        category: pathCategory(courses),
        courses,
    };
}

/** Category chips: every category that at least one path teaches, biggest first. */
export function pathCategories(paths) {
    const map = new Map();
    for (const path of paths) {
        const seen = new Set();
        for (const course of path.courses) {
            if (!course.category || seen.has(course.category.id)) continue;
            seen.add(course.category.id);
            const entry = map.get(course.category.id) || { id: String(course.category.id), name: course.category.name, count: 0 };
            entry.count += 1;
            map.set(course.category.id, entry);
        }
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'));
}

/** Same rule as GET /api/paths?categoryId=: a path with any course in the category. */
export function filterByCategory(paths, categoryId) {
    if (!categoryId) return paths;
    return paths.filter((path) => path.courses.some((course) => String(course.category?.id) === String(categoryId)));
}

async function cardsById() {
    return new Map((await getPublicCards()).map((card) => [card.id, card]));
}

/** `?category=` must be a known category id; anything else shows all paths. */
export async function loadPathList(categoryParam) {
    try {
        const [rows, cards] = await Promise.all([readRoute(await pathsRoute(new Request(`${ORIGIN}/api/paths`))), cardsById()]);
        const all = rows.map((row) => summarizePath(row, cards));
        const categories = pathCategories(all);
        const raw = typeof categoryParam === 'string' ? categoryParam.trim() : '';
        const selected = categories.some((cat) => cat.id === raw) ? raw : '';
        return { data: { total: all.length, paths: filterByCategory(all, selected), categories, selected } };
    } catch (error) {
        console.error('[paths] list failed', { name: error?.name, code: error?.code, status: error?.status });
        return { error: { code: 'INTERNAL_ERROR' } };
    }
}

/** Signed-in learner's state for one path. Pure part exported for tests. */
export function pathProgress(courses, enrolledRow, enrollments) {
    const statusById = new Map(enrollments.map((row) => [Number(row.courseId), String(row.status)]));
    const done = courses.filter((course) => statusById.get(course.id) === 'completed').length;
    const next = courses.find((course) => statusById.get(course.id) !== 'completed') || null;
    return {
        enrolled: Boolean(enrolledRow),
        done,
        total: courses.length,
        nextCourseId: next ? next.id : null,
        startedAny: courses.some((course) => ['in_progress', 'completed'].includes(statusById.get(course.id))),
        completedIds: courses.filter((course) => statusById.get(course.id) === 'completed').map((course) => course.id),
    };
}

async function loadProgress(userId, path) {
    const organizationId = await ensureDefaultOrganization();
    const [row, enrollments] = await Promise.all([
        prisma.user_learning_paths.findUnique({
            where: { user_id_learning_path_id: { user_id: userId, learning_path_id: path.id } },
            select: { status: true },
        }),
        path.courses.length
            ? prisma.enrollment.findMany({
                  where: { userId, organization_id: organizationId, courseId: { in: path.courses.map((course) => course.id) } },
                  select: { courseId: true, status: true },
              })
            : [],
    ]);
    return pathProgress(path.courses, row, enrollments);
}

/** One published path, joined with catalogue cards; null when the API says 404. Deduped per request. */
const fetchPath = cache(async (raw) => {
    const response = await pathRoute(new Request(`${ORIGIN}/api/paths/${raw}`), { params: Promise.resolve({ id: raw }) });
    if (response.status === 404) return null;
    const [row, cards] = await Promise.all([readRoute(response), cardsById()]);
    return summarizePath(row, cards);
});

/**
 * { notFound: true } for a bad or unknown id (the page calls notFound()),
 * { error } when loading fails, otherwise { data: { path, progress } }.
 */
export async function loadPathDetail(id, user) {
    const raw = String(id ?? '');
    if (!PATH_ID.test(raw) || Number(raw) > Number.MAX_SAFE_INTEGER) return { notFound: true };
    try {
        const path = await fetchPath(raw);
        if (!path) return { notFound: true };
        const progress = user?.id ? await loadProgress(user.id, path) : null;
        return { data: { path, progress } };
    } catch (error) {
        console.error('[paths] detail failed', { name: error?.name, code: error?.code, status: error?.status });
        return { error: { code: 'INTERNAL_ERROR' } };
    }
}
