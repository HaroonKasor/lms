#!/usr/bin/env node
/*
 * QA round 7: sweep every qa-r7 / QA-R7 fixture left behind by an interrupted run
 * (users purged through the admin API; QA-R7 courses, packages, books, media rows
 * removed; book files deleted), then print the SQL proof. Local dev only.
 * Run from next-lms/ with DEMO_PASSWORD and QA_PASSWORD set:
 *   node e2e/qa-round7/sweep.qa.mjs
 */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { req, sql, one, admin } from './lib.mjs';
import { envValue } from '../phase7/lib/core.mjs';

const a = await admin();
const out = [];
// courses (unbind, cancel enrolments, delete; SQL fallback only for QA-R7 rows)
for (const { id } of await sql("SELECT id FROM courses WHERE course_code LIKE 'QA-R7-%'")) {
    await sql('UPDATE sections SET lesson_package_id=NULL, book_id=NULL WHERE course_id=?', [id]);
    for (const e of await sql("SELECT id FROM enrollments WHERE course_id=? AND status<>'cancelled'", [id])) await req(`/api/enrollments/${e.id}/cancel`, { method: 'POST', cookie: a, body: {} });
    let d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: a });
    if (d.status === 409) {
        for (const q of [
            'DELETE c FROM certificates c JOIN enrollments e ON e.id=c.enrollment_id WHERE e.course_id=?',
            'DELETE lp FROM learning_progress lp JOIN enrollments e ON e.id=lp.enrollment_id WHERE e.course_id=?',
            'DELETE FROM enrollments WHERE course_id=?',
        ]) await sql(q, [id]).catch(() => {});
        d = await req(`/api/admin/courses/${id}`, { method: 'DELETE', cookie: a });
    }
    out.push(`course ${id}: ${d.status}`);
}
// lesson packages
for (const { id } of await sql("SELECT id FROM lesson_packages WHERE title LIKE 'QA-R7-%'")) {
    await req(`/api/admin/lesson-packages/${id}/unpublish`, { method: 'POST', cookie: a, body: {} });
    const d = await req(`/api/admin/lesson-packages/${id}`, { method: 'DELETE', cookie: a });
    out.push(`package ${id}: ${d.status}`);
}
// books: hard delete with files (the API delete is a soft delete)
const store = path.resolve(envValue('BOOK_STORAGE_DIR') || envValue('MEDIA_STORAGE_DIR') || 'storage/books');
for (const b of await sql("SELECT id, pdf_path p, cover_path c FROM books WHERE title LIKE 'QA-R7-%'")) {
    for (const f of [b.p, b.c]) if (f && /^[\w.-]+$/.test(f)) { try { fs.unlinkSync(path.join(store, f)); } catch { /* gone */ } }
    await sql('DELETE FROM book_courses WHERE book_id=?', [b.id]);
    await sql('DELETE FROM books WHERE id=?', [b.id]);
    out.push(`book ${b.id}: deleted`);
}
await sql("DELETE FROM media_courses WHERE title LIKE 'QA-R7-%' OR title LIKE 'qa-r7%'");
// users
for (const u of await sql("SELECT id, email FROM users WHERE username LIKE 'qa-r7-%' AND purged_at IS NULL")) {
    await req(`/api/admin/users/${u.id}`, { method: 'DELETE', cookie: a });
    const p = await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: a, body: { confirmText: u.email } });
    out.push(`user ${u.id}: purge ${p.status}`);
}
console.log(out.join('\n') || 'nothing to sweep');
const proof = await one(`SELECT
  (SELECT COUNT(*) FROM users WHERE username LIKE 'qa-r7-%') users_live,
  (SELECT COUNT(*) FROM courses WHERE course_code LIKE 'QA-R7-%') courses,
  (SELECT COUNT(*) FROM lesson_packages WHERE title LIKE 'QA-R7-%') packages,
  (SELECT COUNT(*) FROM books WHERE title LIKE 'QA-R7-%') books,
  (SELECT COUNT(*) FROM media_courses WHERE title LIKE 'QA-R7-%' OR title LIKE 'qa-r7%') media_courses,
  (SELECT COUNT(*) FROM question_banks WHERE title LIKE 'QA-R7%') banks,
  (SELECT COUNT(*) FROM assessments WHERE slug LIKE 'qa-r7%') assessments,
  (SELECT COUNT(*) FROM cookie_consent_logs WHERE consent_id LIKE 'qa-r7%') consent,
  (SELECT COUNT(*) FROM newsletter_subscribers WHERE email LIKE 'qa-r7%') newsletter`);
console.log(JSON.stringify(Object.fromEntries(Object.entries(proof).map(([k, v]) => [k, Number(v)]))));
process.exit(0);
