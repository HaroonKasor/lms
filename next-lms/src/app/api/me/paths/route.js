import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { resolveLegacyStatus } from '@/lib/server/enrollment-status';
import { coverUrlFor } from '@/lib/course-authoring/cover-url';

const toId = (value) => (value === null || value === undefined ? null : Number(value));

/**
 * GET /api/me/paths — the caller's learning paths (draft paths excluded,
 * cancelled assignments excluded), each with its courses in order, the
 * caller's status in each course and the path certificate.
 * Contract: docs/specs/phase2-learner.md.
 */
export async function GET(request) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    try {
        const organizationId = await ensureDefaultOrganization();
        const assignments = await prisma.user_learning_paths.findMany({
            where: {
                user_id: session.uid,
                status: { not: 'cancelled' },
                learning_paths: { organization_id: organizationId, status: { in: ['published', 'archived'] } },
            },
            select: {
                status: true,
                assigned_at: true,
                completed_at: true,
                learning_paths: {
                    select: {
                        id: true,
                        code: true,
                        title: true,
                        level: true,
                        cover_path: true,
                        has_certificate: true,
                        status: true,
                        learning_path_courses: {
                            orderBy: { order_no: 'asc' },
                            select: {
                                order_no: true,
                                is_required: true,
                                courses: { select: { id: true, title: true, level: true, estimatedMinutes: true, coverImagePath: true, mediaCourseId: true } },
                            },
                        },
                    },
                },
            },
            orderBy: { assigned_at: 'desc' },
            take: 100,
        });
        const pathIds = assignments.map((row) => row.learning_paths.id);
        const courseIds = [...new Set(assignments.flatMap((row) => row.learning_paths.learning_path_courses.map((item) => String(item.courses.id))))].map((id) => BigInt(id));
        const [enrollments, certificates] = await Promise.all([
            courseIds.length
                ? prisma.enrollment.findMany({
                    where: { userId: session.uid, organization_id: organizationId, courseId: { in: courseIds } },
                    select: { id: true, courseId: true, status: true, progressPercent: true, startedAt: true, completedAt: true },
                })
                : [],
            pathIds.length
                ? prisma.certificate.findMany({
                    where: {
                        learningPathId: { in: pathIds },
                        status: { in: ['issued', 'revoked'] },
                        OR: [{ userId: session.uid }, { enrollment: { userId: session.uid } }],
                    },
                    select: { learningPathId: true, verifyCode: true, issuedAt: true, status: true },
                    orderBy: { id: 'desc' },
                })
                : [],
        ]);
        const enrollmentByCourse = new Map(enrollments.map((row) => [String(row.courseId), row]));
        const certificateByPath = new Map();
        for (const certificate of certificates) {
            const key = String(certificate.learningPathId);
            const existing = certificateByPath.get(key);
            if (!existing || (existing.status !== 'issued' && certificate.status === 'issued')) certificateByPath.set(key, certificate);
        }

        const paths = assignments.map((assignment) => {
            const path = assignment.learning_paths;
            const courses = path.learning_path_courses.map((item) => {
                const enrollment = enrollmentByCourse.get(String(item.courses.id)) || null;
                const status = enrollment ? resolveLegacyStatus(enrollment) : 'NOT_ENROLLED';
                return {
                    id: toId(item.courses.id),
                    title: item.courses.title || '',
                    order: item.order_no,
                    required: item.is_required !== false,
                    level: item.courses.level || null,
                    estimatedMinutes: item.courses.estimatedMinutes ?? null,
                    coverUrl: coverUrlFor(item.courses.coverImagePath),
                    isMedia: item.courses.mediaCourseId !== null && item.courses.mediaCourseId !== undefined,
                    enrollmentId: enrollment ? toId(enrollment.id) : null,
                    status,
                    progressPercent: status === 'COMPLETED' ? 100 : Math.max(0, Math.min(100, Math.round(Number(enrollment?.progressPercent ?? 0)))),
                    completedAt: enrollment?.completedAt || null,
                };
            });
            const required = courses.filter((course) => course.required);
            const completedRequired = required.filter((course) => course.status === 'COMPLETED').length;
            const certificate = certificateByPath.get(String(path.id)) || null;
            return {
                id: toId(path.id),
                code: path.code,
                title: path.title,
                level: path.level,
                coverUrl: path.cover_path || null,
                pathStatus: path.status,
                assignmentStatus: assignment.status,
                assignedAt: assignment.assigned_at,
                completedAt: assignment.completed_at,
                requiredCourses: required.length,
                completedRequiredCourses: completedRequired,
                progressPercent: required.length ? Math.round((completedRequired / required.length) * 100) : 0,
                hasCertificate: Boolean(path.has_certificate),
                certificate: certificate
                    ? { status: certificate.status, verifyCode: certificate.status === 'issued' ? certificate.verifyCode : null, issuedAt: certificate.issuedAt }
                    : null,
                courses,
            };
        });
        return NextResponse.json({ paths });
    } catch (error) {
        console.error('[me/paths] failed', { name: error?.name, code: error?.code });
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
