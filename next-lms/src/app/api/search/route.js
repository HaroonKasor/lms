import { NextResponse } from 'next/server';
import { codedError } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { listPublicCourses, listPublicPaths, toCourseCard } from '@/lib/server/public-catalogue';
import { toPublicUser } from '@/lib/server/public-user';

const types = new Set(['all', 'courses', 'paths', 'instructors']);

export async function GET(request) {
    const rate = takeRateLimitToken({ key: `search:${getRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 60 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const params = new URL(request.url).searchParams;
    const q = String(params.get('q') || '').trim();
    const type = String(params.get('type') || 'all').trim().toLowerCase();
    if (q.length < 2 || q.length > 100 || !types.has(type)) return codedError(400, 'INVALID_QUERY', 'Search query or type is invalid.', q.length < 2 || q.length > 100 ? 'q' : 'type');
    const needle = q.toLocaleLowerCase();
    let rawCourses; let paths;
    try { [rawCourses, paths] = await Promise.all([listPublicCourses(), listPublicPaths()]); } catch { return codedError(500, 'INTERNAL_ERROR', 'Search is temporarily unavailable.'); }
    const courses = rawCourses.map(toCourseCard).filter((course) => [course.title, course.description].join(' ').toLocaleLowerCase().includes(needle)).slice(0, 8);
    const pathResults = paths.filter((path) => [path.title, path.description || '', path.outcome_line || ''].join(' ').toLocaleLowerCase().includes(needle)).slice(0, 8).map((path) => ({ id: Number(path.id), title: path.title, description: path.description || '', level: path.level, coverUrl: path.cover_path || null }));
    const instructorMap = new Map();
    for (const course of rawCourses) for (const item of course.course_instructors || []) {
        const person = toPublicUser(item?.organization_users?.users);
        if (person && person.name.toLocaleLowerCase().includes(needle)) instructorMap.set(person.id, { id: person.id, name: person.name, headline: person.headline, avatarUrl: person.avatarUrl });
    }
    const instructors = [...instructorMap.values()].slice(0, 8);
    return NextResponse.json({ q, type, counts: { courses: courses.length, paths: pathResults.length, instructors: instructors.length }, courses: type === 'all' || type === 'courses' ? courses : [], paths: type === 'all' || type === 'paths' ? pathResults : [], instructors: type === 'all' || type === 'instructors' ? instructors : [] });
}
