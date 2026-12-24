/*
 * QA round 10 cleanup: removes every row created by the qa-r10 scripts (tracked in
 * the scratchpad state file, plus a prefix sweep) by walking foreign keys from
 * the tracked parents, then prints the remaining counts (all must be 0).
 */
import fs from 'node:fs';
import { sql, one, state, saveState } from './lib.mjs';

const fkCache = new Map();
async function children(table) {
    if (!fkCache.has(table)) {
        fkCache.set(table, await sql(`SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = ? AND REFERENCED_COLUMN_NAME = 'id'`, [table]));
    }
    return fkCache.get(table);
}
const hasId = new Map();
async function tableHasId(t) {
    if (!hasId.has(t)) hasId.set(t, Boolean(await one("SELECT 1 x FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME='id'", [t])));
    return hasId.get(t);
}
const q = (name) => `\`${name.replace(/`/g, '')}\``;
let deleted = 0;
async function purge(table, ids, depth = 0) {
    ids = [...new Set(ids.map(Number))].filter(Boolean);
    if (!ids.length || depth > 8) return;
    for (const { t, c } of await children(table)) {
        if (t === table) continue;
        if (await tableHasId(t)) {
            const rows = await sql(`SELECT id FROM ${q(t)} WHERE ${q(c)} IN (?)`, [ids]);
            if (rows.length) await purge(t, rows.map((r) => r.id), depth + 1);
        } else {
            const r = await sql(`DELETE FROM ${q(t)} WHERE ${q(c)} IN (?)`, [ids]);
            deleted += Number(r.affectedRows || 0);
        }
    }
    const r = await sql(`DELETE FROM ${q(table)} WHERE id IN (?)`, [ids]);
    deleted += Number(r.affectedRows || 0);
}

const sweep = async (s, p) => (await sql(s, [p])).map((r) => r.id);
const users = [...state.users, ...(await sweep('SELECT id FROM users WHERE username LIKE ?', 'qa-r10-%')), ...(await sweep('SELECT id FROM users WHERE email LIKE ?', 'qa-r10-%'))];
const banks = [...(state.banks || []), ...(await sweep('SELECT id FROM question_banks WHERE title LIKE ?', 'QA-R10-%'))];
const courses = [...state.courses, ...(await sweep('SELECT id FROM courses WHERE course_code LIKE ?', 'QA-R10-%'))];
const mcs = [...state.mediaCourses, ...(await sweep('SELECT id FROM media_courses WHERE title LIKE ?', 'QA-R10-%'))];
const items = [...state.mediaItems, ...(await sweep('SELECT id FROM media_items WHERE title LIKE ?', 'QA-R10-%'))];
const assessments = [...state.assessments, ...(await sweep('SELECT id FROM assessments WHERE slug LIKE ?', 'qa-r10-%'))];

// Sections may point at packages/books of our courses; unbind before walking.
if (courses.length) await sql('UPDATE sections SET lesson_package_id = NULL, book_id = NULL WHERE course_id IN (?)', [courses]);
if (courses.length) await sql('UPDATE courses SET media_course_id = NULL WHERE id IN (?)', [courses]);
await purge('assessments', assessments);
await purge('courses', courses);
await purge('question_banks', banks);
await purge('media_courses', mcs);
await purge('media_items', items);
await sql("DELETE FROM password_reset_tokens WHERE requested_ip = 'qa-r10'");
const notifBefore = users.length ? (await one('SELECT COUNT(*) n FROM notifications WHERE created_by IN (?)', [users])).n : 0;
if (users.length) await sql('DELETE FROM cookie_consent_logs WHERE user_id IN (?)', [users]);
await purge('users', users);
for (const f of state.files) { try { fs.unlinkSync(f); } catch { /* already gone */ } }
// Rows without a foreign key to our users: newsletter (by e-mail) and anonymous consent logs from the test networks.
await sql("DELETE FROM newsletter_subscribers WHERE email LIKE 'qa-r10-%'");
await sql("DELETE FROM cookie_consent_logs WHERE requested_ip LIKE '203.0.113.%' AND user_agent = 'node' AND created_at >= '2026-12-24'");

const counts = {
    newsletter: (await one("SELECT COUNT(*) n FROM newsletter_subscribers WHERE email LIKE 'qa-r10-%' OR requested_ip LIKE '203.0.113.%'")).n,
    consent_logs: (await one("SELECT COUNT(*) n FROM cookie_consent_logs WHERE requested_ip LIKE '203.0.113.%' AND created_at >= '2026-12-24'")).n,
    notifications_of_tracked_users: users.length ? (await one('SELECT COUNT(*) n FROM notifications WHERE created_by IN (?)', [users])).n : 0,
    audit_rows_of_tracked_users: users.length ? (await one('SELECT COUNT(*) n FROM learning_assets WHERE uploaded_by IN (?)', [users])).n : 0,
    cohorts_qa: (await one("SELECT COUNT(*) n FROM cohorts WHERE code LIKE 'QA-R10-%'")).n,
    users: (await one("SELECT COUNT(*) n FROM users WHERE username LIKE 'qa-r10-%' OR email LIKE 'qa-r10-%'")).n,
    question_banks: (await one("SELECT COUNT(*) n FROM question_banks WHERE title LIKE 'QA-R10-%'")).n,
    quizzes: (await one("SELECT COUNT(*) n FROM quizzes WHERE title LIKE 'QA-R10-%'")).n,
    courses: (await one("SELECT COUNT(*) n FROM courses WHERE course_code LIKE 'QA-R10-%'")).n,
    media_courses: (await one("SELECT COUNT(*) n FROM media_courses WHERE title LIKE 'QA-R10-%'")).n,
    media_items: (await one("SELECT COUNT(*) n FROM media_items WHERE title LIKE 'QA-R10-%'")).n,
    assessments: (await one("SELECT COUNT(*) n FROM assessments WHERE slug LIKE 'qa-r10-%'")).n,
    lesson_packages: (await one("SELECT COUNT(*) n FROM lesson_packages WHERE title LIKE 'QA-R10-%'")).n,
    sections: (await one("SELECT COUNT(*) n FROM sections WHERE title LIKE 'qa-r10%' OR title LIKE 'QA-R10-%'")).n,
    cohorts: (await one("SELECT COUNT(*) n FROM cohorts WHERE name LIKE 'qa-r10%'")).n,
    reset_tokens: (await one("SELECT COUNT(*) n FROM password_reset_tokens WHERE requested_ip='qa-r10' OR user_id IN (SELECT id FROM users WHERE username LIKE 'qa-r10-%')")).n,
    enrollments_of_tracked_courses: courses.length ? (await one('SELECT COUNT(*) n FROM enrollments WHERE course_id IN (?)', [courses])).n : 0,
    certificates_of_tracked_users: users.length ? (await one('SELECT COUNT(*) n FROM certificates WHERE user_id IN (?)', [users])).n : 0,
    media_files_left: state.files.filter((f) => fs.existsSync(f)).length,
};
console.log(`deleted rows: ${deleted} (notifications by our users before: ${notifBefore})`);
console.log(JSON.stringify(counts));
if (Object.values(counts).every((v) => Number(v) === 0)) {
    Object.assign(state, { banks: [], users: [], courses: [], mediaCourses: [], mediaItems: [], assessments: [], files: [] });
    saveState();
    console.log('CLEAN');
}
