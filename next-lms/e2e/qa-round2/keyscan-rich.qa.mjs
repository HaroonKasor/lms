/*
 * QA round 2: key scan as a learner WITH data (demo-learner: enrolments, certificates, path, notes).
 * Run from next-lms/: node e2e/qa-round2/keyscan-rich.qa.mjs   (read-only)
 */
import { req, login, sensitiveKeys, check, note, summary } from './lib.mjs';
const c = (await login('demo-learner')).cookie;
const LIST = ['/api/enrollments', '/api/me/paths', '/api/me/results', '/api/my-learning-summary', '/api/notifications', '/api/notes', '/api/certificates',
  '/api/me/learning-time', '/api/courses/53', '/api/courses/54', '/api/users/profile', '/api/me/assessment-results', '/api/xapi/statements', '/api/course-reviews?courseId=53',
  '/api/paths/1', '/api/media-courses/6/player', '/api/quizzes?id=1', '/api/quizzes?id=2', '/api/enrollments?scope=all', '/api/auth/me', '/api/me/profile'];
for (const p of LIST) {
  const r = await req(p, { cookie: c });
  const keys = [...new Set([...sensitiveKeys(r.data)].map((k) => k.replace(/\[\]/g, '')))];
  const own = /\/api\/(auth\/me|me\/profile|users\/profile)$/.test(p);
  const bad = keys.filter((k) => !(own && /\.(email|username|phone|password|emailVerified)$/.test(k)));
  const others = JSON.stringify(r.data || {}).match(/"(userId|user_id|uid)":(3[6-9]|40|1\d\d|2\d\d)\b/g)?.filter((m) => !m.endsWith(':38')) || [];
  if (bad.length || others.length) check(`demo-learner ${p}`, false, `${r.status} keys=${bad.slice(0, 8).join(',')} foreignIds=${[...new Set(others)].slice(0, 4)}`);
  else note(`demo-learner ${p}`, `${r.status} clean`);
}
process.exit(summary() ? 1 : 0);
