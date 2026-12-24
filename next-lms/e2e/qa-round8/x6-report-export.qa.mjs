import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { registerHooks } from 'node:module';

// Node runs the same report query and generated Prisma client as the CSV route.
const root = new URL('../../', import.meta.url);
const appSource = new URL('src/', root);
loadEnvFile(new URL('.env.local', root));
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'next/server') return nextResolve('next/server.js', context);
        let path;
        if (specifier.startsWith('@/')) path = new URL(specifier.slice(2), appSource);
        else if (specifier.startsWith('.') && context.parentURL?.startsWith(appSource.href)) {
            path = new URL(specifier, context.parentURL);
        }
        if (path && !/\.[a-z]+$/i.test(path.pathname)) {
            for (const extension of ['.js', '.ts']) {
                const file = new URL(path.href + extension);
                if (existsSync(file)) return nextResolve(file.href, context);
            }
        }
        return nextResolve(specifier, context);
    },
});

const PREFIX = 'qa-cxx6-';
const FILL = 1250;
const name = 'learner-status';
const marker = PREFIX + 'report-';
const search = marker + 'match-';
const courseCode = marker + 'course';
const usersWhere = { username: { startsWith: marker } };
let prisma;

try {
    const explicit = ['DB_HOST', 'DB_USER', 'DB_NAME'].some((key) => process.env[key]) || process.env.DB_PASSWORD !== undefined;
    const url = explicit ? null : new URL(process.env.DATABASE_URL);
    const host = explicit ? process.env.DB_HOST?.trim() || '127.0.0.1' : url.hostname;
    const port = explicit ? process.env.DB_PORT?.trim() : url.port;
    const database = explicit ? process.env.DB_NAME?.trim() || 'lms_enterprise' : url.pathname.slice(1);
    if (host !== '127.0.0.1' || Number(port) !== 3307 || database !== 'lms_enterprise') {
        throw new Error('Unexpected QA database target');
    }
    ({ default: prisma } = await import('@/lib/prisma'));
    const { getReport, reportQuery } = await import('@/lib/reports/core');
    const org = await prisma.organizations.findFirst({
        where: { OR: [
            { code: process.env.DEFAULT_ORG_CODE?.trim() || 'LMS' },
            { slug: process.env.DEFAULT_ORG_SLUG?.trim() || 'lms' },
        ] },
        select: { id: true },
    });
    if (!org) throw new Error('Default QA organization missing');

    let course;
    try {
        course = await prisma.$transaction(async (tx) => {
            if (await tx.user.count({ where: usersWhere }) || await tx.course.count({ where: { courseCode } })) {
                throw new Error('QA report fixtures already exist');
            }
            const created = await tx.course.create({
                data: { organization_id: org.id, courseCode, title: courseCode },
                select: { id: true },
            });
            const fixtures = Array.from({ length: FILL }, (_, index) => {
                const username = (index % 2 === 0 ? search : marker + 'other-') + index;
                return { username, email: username + '@example.invalid', passwordHash: 'disabled', status: 'inactive' };
            });
            for (let index = 0; index < FILL; index += 250) {
                await tx.user.createMany({ data: fixtures.slice(index, index + 250) });
            }
            const users = await tx.user.findMany({ where: usersWhere, select: { id: true, username: true } });
            if (users.length !== FILL) throw new Error('Unexpected QA user count');
            for (let index = 0; index < FILL; index += 250) {
                const batch = users.slice(index, index + 250);
                await tx.organization_users.createMany({
                    data: batch.map(({ id, username }) => ({ organization_id: org.id, user_id: id, employee_code: username })),
                });
                await tx.enrollment.createMany({
                    data: batch.map(({ id, username }) => {
                        const seq = Number(username.split('-').at(-1));
                        const completedAt = seq < 650 ? null : new Date(Date.UTC(2026, 0, 1 + seq % 5));
                        return {
                            organization_id: org.id, courseId: created.id, userId: id, completedAt,
                            status: completedAt ? 'completed' : 'enrolled',
                        };
                    }),
                });
            }
            return created;
        }, { timeout: 30000 });

        let mismatches = 0;
        for (const direction of ['asc', 'desc']) {
            // Direction is selected from fixed SQL literals. All values are bound.
            for (const q of ['', search]) {
                const like = q + '%';
                const expected = direction === 'asc'
                    ? await prisma.$queryRaw`SELECT e.id FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.course_id = ${course.id} AND u.username LIKE ${like} ORDER BY e.completed_at ASC, e.id ASC`
                    : await prisma.$queryRaw`SELECT e.id FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.course_id = ${course.id} AND u.username LIKE ${like} ORDER BY e.completed_at DESC, e.id ASC`;
                const [{ total }] = await prisma.$queryRaw`SELECT COUNT(*) AS total FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.course_id = ${course.id} AND u.username LIKE ${like}`;
                const url = new URL('http://localhost:3005/api/admin/reports/learner-status/export');
                url.search = new URLSearchParams({ format: 'csv', courseId: String(course.id), sort: 'completedAt:' + direction, q });
                const query = reportQuery(new Request(url), name);
                const report = await getReport(name, { isAdmin: true }, query, { exportAll: true });
                const ids = report.items.map((row) => row.enrollmentId);
                const equal = report.total === Number(total) && ids.length === expected.length
                    && expected.every((row, index) => Number(row.id) === ids[index]);
                if (!equal) mismatches += 1;
                console.log(`sort=completedAt:${direction} q=${q ? 'match' : 'empty'} SQL=${total} export=${report.total} unique=${new Set(ids).size} orderedIds=${equal ? 'match' : 'mismatch'}`);
            }
        }
        assert.equal(mismatches, 0);
    } finally {
        if (course) {
            await prisma.$transaction(async (tx) => {
                await tx.course.deleteMany({ where: { id: course.id, courseCode } });
                await tx.user.deleteMany({ where: usersWhere });
            });
        }
        const [{ enrollments, memberships, users, courses }] = await prisma.$queryRaw`
            SELECT
                (SELECT COUNT(*) FROM enrollments WHERE course_id = ${course?.id ?? 0}) AS enrollments,
                (SELECT COUNT(*) FROM organization_users WHERE employee_code LIKE ${marker + '%'}) AS memberships,
                (SELECT COUNT(*) FROM users WHERE username LIKE ${marker + '%'}) AS users,
                (SELECT COUNT(*) FROM courses WHERE course_code = ${courseCode}) AS courses`;
        console.log(`SQL cleanup enrollments=${enrollments} memberships=${memberships} users=${users} courses=${courses}`);
        assert.deepEqual([enrollments, memberships, users, courses].map(Number), [0, 0, 0, 0]);
    }
} catch (error) {
    console.error('QA report check failed', { name: error?.name, code: error?.code });
    process.exitCode = 1;
} finally {
    if (prisma) await prisma.$disconnect();
}
