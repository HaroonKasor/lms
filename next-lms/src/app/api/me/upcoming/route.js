import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { attemptsLeft } from '@/lib/design-gaps/quiz';
import { effectiveSettings } from '@/lib/question-bank/attempts';

const ACTIVE_ENROLLMENT_STATUSES = ['enrolled', 'in_progress'];

const UPCOMING_ENROLLMENT_SELECT = {
    id: true,
    courseId: true,
    learningEndAt: true,
    cohorts: { select: { examConfig: true } },
    courses: {
        select: {
            id: true,
            title: true,
            authoringType: true,
            quizzes: {
                where: { status: 'published' },
                select: { id: true, title: true, maxAttempts: true, passingScore: true, timeLimitMin: true, shuffleQuestions: true, shuffleOptions: true, reviewMode: true },
            },
        },
    },
};

/**
 * GET /api/me/upcoming — current learner's still-open assessment deadlines.
 * Question payloads, answers and other learners' attempts are never queried.
 */
export async function GET(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    try {
        const organizationId = await ensureDefaultOrganization();
        const now = new Date();
        const enrollments = await prisma.enrollment.findMany({
            where: {
                userId: session.uid,
                organization_id: organizationId,
                status: { in: ACTIVE_ENROLLMENT_STATUSES },
                learningEndAt: { not: null, gte: now },
            },
            select: UPCOMING_ENROLLMENT_SELECT,
            orderBy: { learningEndAt: 'asc' },
        });

        const enrollmentIds = enrollments.map((enrollment) => enrollment.id);
        const quizIds = enrollments.flatMap((enrollment) => enrollment.courses?.quizzes || []).map((quiz) => quiz.id);
        const [attemptCounts, passedAttempts] = await Promise.all([
            enrollmentIds.length && quizIds.length
                ? prisma.quizAttempt.groupBy({
                    by: ['enrollmentId', 'quizId'],
                    where: { enrollmentId: { in: enrollmentIds }, quizId: { in: quizIds } },
                    _count: { _all: true },
                })
                : [],
            enrollmentIds.length && quizIds.length
                ? prisma.quizAttempt.groupBy({
                    by: ['enrollmentId', 'quizId'],
                    where: { enrollmentId: { in: enrollmentIds }, quizId: { in: quizIds }, passed: true },
                    _count: { _all: true },
                })
                : [],
        ]);
        const attemptedByKey = new Map(attemptCounts.map((row) => [`${row.enrollmentId}:${row.quizId}`, Number(row._count?._all || 0)]));
        const passedKeys = new Set(passedAttempts.map((row) => `${row.enrollmentId}:${row.quizId}`));
        const items = [];
        for (const enrollment of enrollments) {
            for (const quiz of enrollment.courses?.quizzes || []) {
                const key = `${enrollment.id}:${quiz.id}`;
                if (passedKeys.has(key)) continue;
                const settings = effectiveSettings(quiz, enrollment.cohorts?.examConfig);
                items.push({
                    kind: enrollment.courses?.authoringType === 'EXAM' ? 'exam' : 'course',
                    courseId: Number(enrollment.courseId),
                    quizId: Number(quiz.id),
                    title: String(quiz.title || enrollment.courses?.title || '').trim(),
                    dueAt: enrollment.learningEndAt,
                    attemptsLeft: attemptsLeft(settings.maxAttempts, attemptedByKey.get(key) || 0),
                });
            }
        }
        return NextResponse.json(items, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('[me/upcoming] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
