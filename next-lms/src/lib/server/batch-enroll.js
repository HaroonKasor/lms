// Round batch enrolment (4c item 5): POST /api/enrollments/batch with a
// cohortId. Each row goes through the same round rules as a learner's own
// enrolment (window, seats, approval, group restriction, rejected/suspended),
// so an admin batch cannot overfill a round. dryRun runs exactly the same
// rules inside one transaction that is rolled back.
import prisma from '@/lib/prisma';
import { canManageCourse, enrollInAuthoringRound } from '@/lib/course-authoring/service';
import { enrollInRound } from '@/lib/design-gaps/enrollment-service';

export const MAX_BATCH_KEYS = 500;

class DryRunRollback extends Error {}

export function batchError(status, code, message, field) {
    const error = new Error(message);
    Object.assign(error, { status, code, field });
    return error;
}

/** Exact username or email (case-insensitive email), members of the organization only. */
async function resolveKeys(organizationId, keys) {
    const lower = keys.map((key) => key.toLowerCase());
    const users = await prisma.user.findMany({
        where: {
            deletedAt: null,
            OR: [{ username: { in: keys } }, { email: { in: lower } }],
            organization_users: { some: { organization_id: organizationId } },
        },
        select: { id: true, username: true, email: true, status: true },
    });
    const byUsername = new Map(users.map((row) => [String(row.username), row]));
    const byEmail = new Map(users.map((row) => [String(row.email || '').toLowerCase(), row]));
    const map = new Map();
    for (const key of keys) map.set(key, byUsername.get(key) || byEmail.get(key.toLowerCase()) || null);
    return map;
}

async function enrolOne(db, { course, round, organizationId, user }) {
    const args = { prisma: db, organizationId, userId: user.id, courseId: course.id, cohortId: round.id };
    try {
        const result = course.authoringType ? await enrollInAuthoringRound(args) : await enrollInRound(args);
        if (result?.error) return { result: 'error', code: result.error };
        const enrollment = result?.enrollment || result;
        const status = String(enrollment?.status || '').toLowerCase();
        return { result: status === 'pending' ? 'pending' : 'enrolled', enrollmentId: enrollment?.id ? Number(enrollment.id) : null };
    } catch (error) {
        if (error?.code && /^[A-Z][A-Z_]+$/.test(String(error.code))) return { result: 'error', code: error.code };
        throw error;
    }
}

export async function batchEnrollRound({ session, organizationId, courseId, cohortId, userKeys, dryRun = false }) {
    if (!Number.isSafeInteger(courseId) || courseId <= 0) throw batchError(400, 'INVALID_COURSE', 'courseId ไม่ถูกต้อง', 'courseId');
    if (!Number.isSafeInteger(cohortId) || cohortId <= 0) throw batchError(400, 'INVALID_ROUND', 'cohortId ไม่ถูกต้อง', 'cohortId');
    if (!Array.isArray(userKeys) || userKeys.length === 0 || userKeys.length > MAX_BATCH_KEYS || userKeys.some((key) => typeof key !== 'string' || key.trim().length === 0 || key.trim().length > 320)) {
        throw batchError(400, 'INVALID_USER_KEYS', `userKeys ต้องเป็นชื่อผู้ใช้หรืออีเมล 1–${MAX_BATCH_KEYS} รายการ`, 'userKeys');
    }
    if (typeof dryRun !== 'boolean') throw batchError(400, 'INVALID_DRY_RUN', 'dryRun ต้องเป็น true/false', 'dryRun');

    const course = await prisma.course.findFirst({
        where: { id: courseId, organization_id: organizationId },
        select: { id: true, authoringType: true, createdById: true },
    });
    if (!course) throw batchError(404, 'COURSE_NOT_FOUND', 'ไม่พบหลักสูตร', 'courseId');
    if (!canManageCourse(session, course)) throw batchError(403, 'COURSE_FORBIDDEN', 'จัดการได้เฉพาะหลักสูตรของคุณ', 'courseId');
    const round = await prisma.cohorts.findFirst({ where: { id: cohortId, course_id: course.id }, select: { id: true } });
    if (!round) throw batchError(404, 'ROUND_NOT_FOUND', 'ไม่พบรอบนี้ในหลักสูตร', 'cohortId');

    const keys = [...new Set(userKeys.map((key) => key.trim()))];
    const users = await resolveKeys(organizationId, keys);
    const run = async (db) => {
        const rows = [];
        for (const key of keys) {
            const user = users.get(key);
            if (!user) rows.push({ key, result: 'error', code: 'USER_NOT_FOUND' });
            else if (user.status !== 'active') rows.push({ key, userId: Number(user.id), result: 'error', code: 'USER_INACTIVE' });
            else rows.push({ key, userId: Number(user.id), ...(await enrolOne(db, { course, round, organizationId, user })) });
        }
        return rows;
    };

    let rows;
    if (dryRun) {
        try {
            await prisma.$transaction(async (tx) => {
                // The services open their own transaction: run them inside this one.
                const scoped = new Proxy(tx, { get: (target, prop) => (prop === '$transaction' ? (work) => work(tx) : target[prop]) });
                rows = await run(scoped);
                throw new DryRunRollback('dry run');
            }, { timeout: 60_000, maxWait: 10_000 });
        } catch (error) {
            if (!(error instanceof DryRunRollback)) throw error;
        }
        // Ids from the rolled-back transaction do not exist.
        rows = rows.map(({ enrollmentId: _rolledBack, ...row }) => row);
    } else {
        rows = await run(prisma);
    }
    const summary = rows.reduce((acc, row) => ({ ...acc, [row.result]: (acc[row.result] || 0) + 1 }), {});
    return { dryRun, courseId, cohortId, total: rows.length, summary, rows };
}
