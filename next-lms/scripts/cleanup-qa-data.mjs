// Removes QA / smoke test data from a LOCAL development database
// (docs/phase7-cleanup.md §4). Dry run by default: it only counts and lists.
//   node scripts/cleanup-qa-data.mjs [--apply] [--only=courses|content|users|files] [http://localhost:3000]
//
// Safety rules:
// - Local only: refuses NODE_ENV=production, a database host other than
//   localhost/127.0.0.1/::1, and an admin API base URL that is not local.
// - Explicit allowlist, never a pattern alone. Always protected: every demo-*
//   user, the seeded courses 46–54 and 252 (and everything attached to them),
//   and the seed-books content ("บทเรียนเริ่มต้น", "คู่มือเริ่มต้น…").
// - Courses: one transaction per course: its questionnaire responses
//   (FK RESTRICT), then its enrolments (progress, attempts, certificates
//   cascade), then the course (sections, rounds, packages, quizzes, bindings cascade).
// - Users: through the admin API (trash, then purge-now) so the audit trail,
//   demo protection and the RBAC membership guard all apply. No SQL on users.
// - Files: the existing scripts (cleanup-phase6-files.mjs, cleanup-cover-orphans.mjs),
//   in the same dry-run/apply mode.
// - Idempotent: a second run finds nothing left to do.
import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createSessionToken } from '../src/lib/session.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.find((arg) => arg.startsWith('--only='))?.split('=')[1] || null;
const STEPS = ['courses', 'content', 'users', 'files'];
if (only && !STEPS.includes(only)) throw new Error(`--only must be one of ${STEPS.join(', ')}`);
const run = (step) => !only || only === step;
const base = new URL(args.find((arg) => /^https?:\/\//.test(arg)) || 'http://localhost:3000');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') throw new Error('Refusing to run with NODE_ENV=production.');
if (!LOCAL_HOSTS.has(base.hostname)) throw new Error('The admin API base URL must be local.');
const db = new URL(String(process.env.DATABASE_URL || ''));
if (!LOCAL_HOSTS.has(db.hostname)) throw new Error('Refusing: DATABASE_URL does not point at a local database.');

// ---------------------------------------------------------------- allowlist
const PROTECTED_COURSE_IDS = [46, 47, 48, 49, 50, 51, 52, 53, 54, 252];
const SEED_CONTENT_TITLES = ['บทเรียนเริ่มต้น'];
const SEED_CONTENT_PREFIXES = ['คู่มือเริ่มต้น'];
const QA_USERS = `(u.username LIKE 'qa-%' OR u.username LIKE 'smoke-%' OR u.email LIKE 'r5t%@example.test' OR u.email LIKE 'r5probe-%@example.test')
    AND u.username NOT LIKE 'demo-%' AND u.purged_at IS NULL`;
const QA_COURSES = `c.course_code LIKE 'QA-%' AND c.id NOT IN (${PROTECTED_COURSE_IDS.join(',')})`;
const notSeedTitle = (column) => `${column} NOT IN (${SEED_CONTENT_TITLES.map(() => '?').join(',')}) AND ${SEED_CONTENT_PREFIXES.map(() => `${column} NOT LIKE ?`).join(' AND ')}`;
const seedParams = [...SEED_CONTENT_TITLES, ...SEED_CONTENT_PREFIXES.map((prefix) => `${prefix}%`)];

const pool = mariadb.createPool({
    host: db.hostname, port: Number(db.port || 3306), user: decodeURIComponent(db.username), password: decodeURIComponent(db.password),
    database: decodeURIComponent(db.pathname.slice(1)), connectionLimit: 2, bigIntAsNumber: true,
});
const summary = { mode: apply ? 'APPLY' : 'DRY RUN', courses: {}, content: {}, users: {}, files: {} };
const sample = (rows, key = 'id') => rows.slice(0, 15).map((row) => row[key]).join(', ') + (rows.length > 15 ? ` … (+${rows.length - 15})` : '');

async function coursesStep(conn) {
    const courses = await conn.query(`SELECT c.id FROM courses c WHERE ${QA_COURSES} ORDER BY c.id`);
    const ids = courses.map((row) => row.id);
    const count = async (sql) => (ids.length ? Number((await conn.query(sql, [ids]))[0].n) : 0);
    summary.courses = {
        courses: ids.length,
        ids: sample(courses),
        enrolments: await count('SELECT COUNT(*) n FROM enrollments WHERE course_id IN (?)'),
        rounds: await count('SELECT COUNT(*) n FROM cohorts WHERE course_id IN (?)'),
        sections: await count('SELECT COUNT(*) n FROM sections WHERE course_id IN (?)'),
        packages: await count('SELECT COUNT(*) n FROM lesson_packages WHERE course_id IN (?)'),
        quizzes: await count('SELECT COUNT(*) n FROM quizzes WHERE course_id IN (?)'),
        questionnaireResponses: await count('SELECT COUNT(*) n FROM questionnaire_responses WHERE course_id IN (?)'),
        certificates: await count('SELECT COUNT(*) n FROM certificates ce JOIN enrollments e ON e.id = ce.enrollment_id WHERE e.course_id IN (?)'),
        deleted: 0,
        failed: [],
    };
    if (!apply) return;
    for (const id of ids) {
        try {
            await conn.beginTransaction();
            await conn.query('DELETE FROM questionnaire_responses WHERE course_id = ?', [id]);
            await conn.query('DELETE FROM enrollments WHERE course_id = ?', [id]);
            await conn.query('DELETE FROM courses WHERE id = ?', [id]);
            await conn.commit();
            summary.courses.deleted += 1;
        } catch (error) {
            await conn.rollback();
            summary.courses.failed.push(`${id}: ${error.code || error.message}`);
        }
    }
}

/** QA-titled content not attached to a protected course; each row in its own transaction, FK refusals reported. */
async function contentStep(conn) {
    const protectedIds = PROTECTED_COURSE_IDS.join(',');
    const sets = {
        books: { select: `SELECT b.id FROM books b WHERE b.title LIKE 'QA%' AND ${notSeedTitle('b.title')} AND NOT EXISTS (SELECT 1 FROM book_courses bc WHERE bc.book_id = b.id AND bc.course_id IN (${protectedIds})) AND NOT EXISTS (SELECT 1 FROM sections s WHERE s.book_id = b.id AND s.course_id IN (${protectedIds}))`, params: seedParams, remove: 'DELETE FROM books WHERE id = ?' },
        lessonPackages: { select: `SELECT p.id FROM lesson_packages p WHERE p.title LIKE 'QA%' AND ${notSeedTitle('p.title')} AND p.course_id NOT IN (${protectedIds})`, params: seedParams, remove: 'DELETE FROM lesson_packages WHERE id = ?' },
        quizzes: { select: `SELECT q.id FROM quizzes q WHERE q.title LIKE 'QA%' AND q.course_id NOT IN (${protectedIds})`, remove: 'DELETE FROM quizzes WHERE id = ?' },
        questionnaires: { select: `SELECT q.id FROM questionnaires q WHERE q.title LIKE 'QA%' AND NOT EXISTS (SELECT 1 FROM courses c WHERE c.questionnaire_id = q.id AND c.id IN (${protectedIds})) AND NOT EXISTS (SELECT 1 FROM questionnaire_responses r WHERE r.questionnaire_id = q.id)`, remove: 'DELETE FROM questionnaires WHERE id = ?' },
        mediaCourses: { select: `SELECT m.id FROM media_courses m WHERE m.title LIKE 'QA%' AND NOT EXISTS (SELECT 1 FROM courses c WHERE c.media_course_id = m.id AND c.id IN (${protectedIds}))`, remove: 'DELETE FROM media_courses WHERE id = ?' },
        mediaItems: { select: "SELECT i.id FROM media_items i WHERE i.title LIKE 'QA%' AND NOT EXISTS (SELECT 1 FROM media_course_items x JOIN media_courses m ON m.id = x.media_course_id WHERE x.media_item_id = i.id AND m.title NOT LIKE 'QA%')", remove: 'DELETE FROM media_items WHERE id = ?' },
        questionBanks: { select: "SELECT b.id FROM question_banks b WHERE b.title LIKE 'QA%' AND NOT EXISTS (SELECT 1 FROM quiz_draw_rules r JOIN quizzes q ON q.id = r.quiz_id WHERE r.bank_id = b.id AND q.title NOT LIKE 'QA%')", remove: 'DELETE FROM question_banks WHERE id = ?' },
    };
    for (const [name, set] of Object.entries(sets)) {
        let rows = [];
        try { rows = await conn.query(set.select, set.params || []); } catch (error) { summary.content[name] = { error: error.code || error.message }; continue; }
        const entry = { found: rows.length, ids: sample(rows), deleted: 0, skipped: [] };
        summary.content[name] = entry;
        if (!apply) continue;
        for (const { id } of rows) {
            try {
                await conn.beginTransaction();
                await conn.query(set.remove, [id]);
                await conn.commit();
                entry.deleted += 1;
            } catch (error) {
                await conn.rollback();
                entry.skipped.push(`${id}: ${error.code || error.message}`); // e.g. ER_ROW_IS_REFERENCED (FK RESTRICT)
            }
        }
    }
}

async function usersStep(conn) {
    const users = await conn.query(`SELECT u.id, u.email, u.deleted_at FROM users u WHERE ${QA_USERS} ORDER BY u.id`);
    summary.users = { found: users.length, alreadyTrashed: users.filter((u) => u.deleted_at).length, ids: sample(users), trashed: 0, purged: 0, failed: [] };
    if (!apply || !users.length) return;
    const [admin] = await conn.query("SELECT id, token_version FROM users WHERE username = 'demo-admin' AND deleted_at IS NULL LIMIT 1");
    if (!admin) throw new Error('demo-admin is required for the admin API; run the seed first.');
    const token = await createSessionToken({ uid: Number(admin.id), role: 'admin', tv: Number(admin.token_version || 0), rm: 0 }, { ttlSeconds: 900 });
    const call = (path, init = {}) => fetch(new URL(path, base), { ...init, headers: { cookie: `lms_session=${token}`, 'content-type': 'application/json', ...(init.headers || {}) } });
    for (const user of users) {
        try {
            if (!user.deleted_at) {
                const trashed = await call(`/api/users?id=${user.id}`, { method: 'DELETE' });
                if (trashed.status !== 200) throw new Error(`trash ${trashed.status}`);
                summary.users.trashed += 1;
            }
            const purged = await call(`/api/admin/users/${user.id}/purge-now`, { method: 'POST', body: JSON.stringify({ confirmText: user.email }) });
            if (purged.status !== 200) throw new Error(`purge ${purged.status}`);
            summary.users.purged += 1;
        } catch (error) {
            summary.users.failed.push(`${user.id}: ${error.message}`);
        }
    }
}

async function filesStep() {
    const exec = promisify(execFile);
    for (const script of ['scripts/cleanup-phase6-files.mjs', 'scripts/cleanup-cover-orphans.mjs']) {
        const { stdout } = await exec(process.execPath, [script, ...(apply ? ['--apply'] : [])], { cwd: process.cwd(), maxBuffer: 10 * 1024 * 1024 });
        summary.files[script] = stdout.trim().split('\n').pop();
    }
}

const conn = await pool.getConnection();
try {
    if (run('courses')) await coursesStep(conn);
    if (run('content')) await contentStep(conn);
    if (run('users')) await usersStep(conn);
    if (run('files')) await filesStep();
} finally {
    conn.release();
    await pool.end();
}
console.log(JSON.stringify(summary, null, 2));
if (!apply) console.log('Dry run: nothing was changed. Pass --apply to delete.');
