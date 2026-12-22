import { NextResponse } from 'next/server';
import { codedError } from '@/lib/server/api-errors';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import { findCoursesWithProvider } from '@/lib/server/course-finder';
import { listPublicCourses, listPublicPaths, toCourseCard } from '@/lib/server/public-catalogue';

let daily = { day: '', count: 0 };
function takeDailyCap() {
    const day = new Date().toISOString().slice(0, 10);
    if (daily.day !== day) daily = { day, count: 0 };
    const cap = Math.max(1, Math.min(100_000, Number(process.env.AI_DAILY_CAP || 200) || 200));
    if (daily.count >= cap) return false;
    daily.count += 1; return true;
}

export async function POST(request) {
    const rate = takeRateLimitToken({ key: `course-finder:${getRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 10 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const { data, response } = await readJsonBody(request);
    if (response) return response.status === 413 ? response : codedError(400, 'INVALID_JSON', 'Invalid JSON body.');
    if (!data || Array.isArray(data) || typeof data !== 'object' || typeof data.message !== 'string') return codedError(400, 'INVALID_MESSAGE', 'Message must be 1 to 500 characters.', 'message');
    const message = data.message.trim();
    if (!message || message.length > 500) return codedError(400, 'INVALID_MESSAGE', 'Message must be 1 to 500 characters.', 'message');
    if (!takeDailyCap()) return codedError(429, 'AI_DAILY_CAP_REACHED', 'The AI recommendation limit has been reached.');
    if (process.env.NODE_ENV !== 'production' && message.includes('#error')) return NextResponse.json({ reply: 'ขออภัย ระบบแนะนำหลักสูตรขัดข้องชั่วคราว', courses: [], paths: [], refused: false, fallback: true });
    let cards;
    let catalogue;
    try {
        const [courses, paths] = await Promise.all([listPublicCourses(), listPublicPaths()]);
        cards = courses.map(toCourseCard);
        catalogue = { courses: cards.map((course) => ({ ...course, searchText: [course.title, course.description, ...course.instructors.map((i) => i.name)].join(' ').toLowerCase() })), paths: paths.map((path) => ({ id: Number(path.id), title: path.title, description: path.description || '', level: path.level, coverUrl: path.cover_path || null, searchText: [path.title, path.description || '', path.outcome_line || ''].join(' ').toLowerCase() })) };
    } catch (error) {
        console.error('[course-finder] catalogue failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ไม่สามารถโหลดข้อมูลหลักสูตรได้');
    }
    try {
        const answer = await findCoursesWithProvider(message, catalogue);
        const courseIds = new Set(answer.courseIds.map(Number)); const pathIds = new Set(answer.pathIds.map(Number));
        return NextResponse.json({ reply: answer.reply, courses: cards.filter((course) => courseIds.has(course.id)).slice(0, 3), paths: catalogue.paths.filter((path) => pathIds.has(path.id)).map(({ searchText, ...path }) => path).slice(0, 2), refused: false, fallback: false });
    } catch {
        return NextResponse.json({ reply: 'ขออภัย ระบบแนะนำหลักสูตรขัดข้องชั่วคราว', courses: [], paths: [], refused: false, fallback: true });
    }
}
