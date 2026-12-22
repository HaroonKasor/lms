import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

const n = (value) => Number(value || 0);
const day = (value) => value.toISOString().slice(0, 10);
const scorePercent = (rows) => rows.length ? Math.round((rows.reduce((sum, row) => sum + n(row.score), 0) / rows.length) * 10000) / 100 : 0;
function periodStart(days, now = new Date()) { const start = new Date(now); start.setUTCDate(start.getUTCDate() - days + 1); start.setUTCHours(0, 0, 0, 0); return start; }

export async function GET(request) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return auth.response;
    const range = new URL(request.url).searchParams.get('range') || '30d';
    if (!['7d', '30d', '90d'].includes(range)) return codedError(400, 'INVALID_RANGE', 'ช่วงเวลารายงานไม่ถูกต้อง');
    try {
        const organizationId = await ensureDefaultOrganization();
        const days = Number(range.slice(0, -1)); const since = periodStart(days); const previousSince = periodStart(days * 2);
        const courseIds = auth.session.isAdmin ? null : (await prisma.courseInstructor.findMany({ where: { organization_id: organizationId, userId: auth.session.uid }, select: { courseId: true } })).map((row) => row.courseId);
        const course = { organization_id: organizationId, ...(courseIds ? { id: { in: courseIds } } : {}) };
        const enrollmentBase = { organization_id: organizationId, courses: course };
        const enrollments = await prisma.enrollment.findMany({ where: enrollmentBase, select: { id: true, courseId: true, userId: true, status: true, enrolledAt: true, completedAt: true, courses: { select: { title: true } } } });
        const enrollmentIds = enrollments.map((row) => row.id); const userIds = [...new Set(enrollments.map((row) => row.userId))];
        const [activeLearners, enrolmentCount, completionCount, attempts, previousAttempts, certificates, previousCertificates, times, previousTimes, pending] = await Promise.all([
            prisma.enrollment.count({ where: { ...enrollmentBase, status: { in: ['enrolled', 'in_progress'] } } }),
            prisma.enrollment.count({ where: { ...enrollmentBase, enrolledAt: { gte: since } } }),
            prisma.enrollment.count({ where: { ...enrollmentBase, completedAt: { gte: since } } }),
            prisma.quizAttempt.findMany({ where: { submittedAt: { gte: since, not: null }, enrollmentId: { in: enrollmentIds } }, select: { score: true, enrollmentId: true } }),
            prisma.quizAttempt.findMany({ where: { submittedAt: { gte: previousSince, lt: since, not: null }, enrollmentId: { in: enrollmentIds } }, select: { score: true } }),
            prisma.certificate.count({ where: { status: 'issued', issuedAt: { gte: since }, enrollment: { is: enrollmentBase } } }),
            prisma.certificate.count({ where: { status: 'issued', issuedAt: { gte: previousSince, lt: since }, enrollment: { is: enrollmentBase } } }),
            prisma.learningTimeDaily.findMany({ where: { userId: { in: userIds }, day: { gte: since } }, select: { day: true, seconds: true } }),
            prisma.learningTimeDaily.findMany({ where: { userId: { in: userIds }, day: { gte: previousSince, lt: since } }, select: { seconds: true } }),
            prisma.enrollment.findMany({ where: { ...enrollmentBase, status: 'pending' }, orderBy: { enrolledAt: 'asc' }, take: 5, select: { id: true, courseId: true, enrolledAt: true, organization_users: { select: { users: { select: { username: true, email: true } } } }, courses: { select: { title: true } } } }),
        ]);
        const current = enrollments.filter((row) => row.enrolledAt >= since); const previous = enrollments.filter((row) => row.enrolledAt >= previousSince && row.enrolledAt < since);
        const active = Number(activeLearners);
        const activePrevious = enrollments.filter((row) => ['enrolled', 'in_progress'].includes(String(row.status)) && row.enrolledAt < since).length;
        const kpis = { activeLearners: active, enrolments: Number(enrolmentCount), completions: Number(completionCount), certificates, averageScore: scorePercent(attempts), learningMinutes: Math.round(times.reduce((sum, row) => sum + n(row.seconds), 0) / 60) };
        const previousKpis = { activeLearners: activePrevious, enrolments: previous.length, completions: enrollments.filter((row) => row.completedAt && row.completedAt >= previousSince && row.completedAt < since).length, certificates: previousCertificates, averageScore: scorePercent(previousAttempts), learningMinutes: Math.round(previousTimes.reduce((sum, row) => sum + n(row.seconds), 0) / 60) };
        const keys = []; for (let cursor = new Date(since); cursor <= new Date(); cursor.setUTCDate(cursor.getUTCDate() + 1)) keys.push(day(cursor));
        const trend = keys.map((date) => ({ date, enrolments: current.filter((row) => day(row.enrolledAt) === date).length, completions: enrollments.filter((row) => row.completedAt && day(row.completedAt) === date).length, learningMinutes: Math.round(times.filter((row) => day(row.day) === date).reduce((sum, row) => sum + n(row.seconds), 0) / 60) }));
        const topCourses = [...new Map(current.map((row) => [String(row.courseId), row])).values()].map((courseRow) => { const rows = current.filter((row) => String(row.courseId) === String(courseRow.courseId)); const ids = new Set(rows.map((row) => String(row.id))); const courseAttempts = attempts.filter((attempt) => ids.has(String(attempt.enrollmentId))); return { courseId: n(courseRow.courseId), title: courseRow.courses.title, enrolments: rows.length, completions: rows.filter((row) => row.completedAt).length, averageScore: scorePercent(courseAttempts) }; }).sort((a, b) => b.enrolments - a.enrolments).slice(0, 10);
        return NextResponse.json({ range, kpis, previousKpis, averageScoreUnit: 'percent', trend, topCourses, pendingApprovals: pending.map((row) => ({ id: n(row.id), courseId: n(row.courseId), course: row.courses.title, learner: row.organization_users?.users?.username || row.organization_users?.users?.email || '', requestedAt: row.enrolledAt })) });
    } catch (error) {
        console.error('[dashboard]', { name: error?.name, code: error?.code });
        return codedError(500, 'DASHBOARD_FAILED', 'ไม่สามารถสร้างแดชบอร์ดได้');
    }
}
