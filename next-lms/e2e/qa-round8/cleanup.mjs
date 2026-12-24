/*
 * QA round 8 cleanup: removes every row created by the qa-r8 scripts (tracked in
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
const users = [...state.users, ...(await sweep('SELECT id FROM users WHERE username LIKE ?', 'qa-r8-%'))];
const courses = [...state.courses, ...(await sweep('SELECT id FROM courses WHERE course_code LIKE ?', 'QA-R8-%'))];
const mcs = [...state.mediaCourses, ...(await sweep('SELECT id FROM media_courses WHERE title LIKE ?', 'QA-R8-%'))];
const items = [...state.mediaItems, ...(await sweep('SELECT id FROM media_items WHERE title LIKE ?', 'QA-R8-%'))];
const assessments = [...state.assessments, ...(await sweep('SELECT id FROM assessments WHERE slug LIKE ?', 'qa-r8-%'))];

// Sections may point at packages/books of our courses; unbind before walking.
if (courses.length) await sql('UPDATE sections SET lesson_package_id = NULL, book_id = NULL WHERE course_id IN (?)', [courses]);
if (courses.length) await sql('UPDATE courses SET media_course_id = NULL WHERE id IN (?)', [courses]);
await purge('assessments', assessments);
await purge('courses', courses);
await purge('media_courses', mcs);
await purge('media_items', items);
await sql("DELETE FROM password_reset_tokens WHERE requested_ip = 'qa-r8'");
await purge('users', users);
for (const f of state.files) { try { fs.unlinkSync(f); } catch { /* already gone */ } }

const counts = {
    users: (await one("SELECT COUNT(*) n FROM users WHERE username LIKE 'qa-r8-%'")).n,
    courses: (await one("SELECT COUNT(*) n FROM courses WHERE course_code LIKE 'QA-R8-%'")).n,
    media_courses: (await one("SELECT COUNT(*) n FROM media_courses WHERE title LIKE 'QA-R8-%'")).n,
    media_items: (await one("SELECT COUNT(*) n FROM media_items WHERE title LIKE 'QA-R8-%'")).n,
    assessments: (await one("SELECT COUNT(*) n FROM assessments WHERE slug LIKE 'qa-r8-%'")).n,
    lesson_packages: (await one("SELECT COUNT(*) n FROM lesson_packages WHERE title LIKE 'QA-R8-%'")).n,
    sections: (await one("SELECT COUNT(*) n FROM sections WHERE title LIKE 'qa-r8%' OR title LIKE 'QA-R8-%'")).n,
    cohorts: (await one("SELECT COUNT(*) n FROM cohorts WHERE name LIKE 'qa-r8%'")).n,
    reset_tokens: (await one("SELECT COUNT(*) n FROM password_reset_tokens WHERE requested_ip='qa-r8' OR user_id IN (SELECT id FROM users WHERE username LIKE 'qa-r8-%')")).n,
    enrollments_of_tracked_courses: courses.length ? (await one('SELECT COUNT(*) n FROM enrollments WHERE course_id IN (?)', [courses])).n : 0,
    certificates_of_tracked_users: users.length ? (await one('SELECT COUNT(*) n FROM certificates WHERE user_id IN (?)', [users])).n : 0,
    media_files_left: state.files.filter((f) => fs.existsSync(f)).length,
};
console.log(`deleted rows: ${deleted}`);
console.log(JSON.stringify(counts));
if (Object.values(counts).every((v) => Number(v) === 0)) {
    Object.assign(state, { users: [], courses: [], mediaCourses: [], mediaItems: [], assessments: [], files: [] });
    saveState();
    console.log('CLEAN');
}
