/*
 * QA round 3: lesson-package authoring ownership (instructor 2 = qa learner promoted in the DB, owns nothing).
 * Run from next-lms/: node e2e/qa-round3/package-owner.qa.mjs   (creates one qa-r2-* user)
 */
import { check, summary, req, login } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { makeLearner, QA_PW } from '../qa-round2/fixtures.mjs';
const u = await makeLearner('instr2c');
await withDb((c) => c.query('UPDATE user_roles SET role_id=37 WHERE user_id=?', [u.id]));
const I2 = (await login(u.username, QA_PW)).cookie;
const pkg = (await withDb((c) => c.query("SELECT id FROM lesson_packages WHERE title LIKE 'QA-R3%' ORDER BY id DESC LIMIT 1")))[0]?.id;
for (const [label, method, path, body] of [['create on foreign course 53', 'POST', '/api/admin/lesson-packages', { title: 'x', courseId: 53 }], ['GET foreign package', 'GET', `/api/admin/lesson-packages/${pkg}`],
  ['PATCH foreign package', 'PATCH', `/api/admin/lesson-packages/${pkg}`, { title: 'pwn' }], ['add page', 'POST', `/api/admin/lesson-packages/${pkg}/pages`, { type: 'content', markdown: 'x' }],
  ['publish', 'POST', `/api/admin/lesson-packages/${pkg}/publish`], ['DELETE', 'DELETE', `/api/admin/lesson-packages/${pkg}`]]) {
  const r = await req(path, { method, cookie: I2, body });
  check(`instructor 2 ${label} -> 403/404`, [403, 404].includes(r.status), `${r.status} ${r.data?.error?.code}`);
}
const list = await req('/api/admin/lesson-packages', { cookie: I2 });
check('instructor 2 package list is empty', list.status === 200 && (list.data?.packages || []).length === 0, `${list.status} n=${(list.data?.packages || []).length}`);
process.exit(summary() ? 1 : 0);
