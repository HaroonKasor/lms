/* QA round 9 / E re-check: E-57 with a fresh admin (the 6/min export limit was spent by E-50..56), E-52 detail. */
import { req, rec, saveResults, mkUserLoggedIn, ex, leaks } from './lib.mjs';
const code = (r) => r.data?.error?.code ?? r.data?.code;
const admin = await mkUserLoggedIn('e2adm', { roles: ['ADMIN'] });
let r = await req('/api/admin/reports/nope/export?format=csv', { cookie: admin.cookie });
rec('E2-57', 'export of an unknown report name', r, [400, 404].includes(r.status) && Boolean(code(r)) && !leaks(r) && !/P20\d\d/.test(r.text), ex(r, 120));
r = await req('/api/admin/reports/__proto__/export?format=csv', { cookie: admin.cookie });
rec('E2-57b', 'export of report "__proto__"', r, [400, 404].includes(r.status) && !leaks(r) && !/P20\d\d/.test(r.text), ex(r, 120));
r = await req('/api/admin/reports/nope?page=1', { cookie: admin.cookie });
rec('E2-57c', 'JSON of an unknown report name', r, [400, 404].includes(r.status) && !leaks(r), ex(r, 120));
r = await req(`/api/admin/reports/learner-status?courseId=${'9'.repeat(25)}`, { cookie: admin.cookie });
rec('E2-52', 'JSON report courseId 25 digits (unsafe integer)', r, r.status === 400, ex(r, 120));
r = await req(`/api/admin/reports/learner-status/export?format=csv&courseId=${'9'.repeat(25)}`, { cookie: admin.cookie });
rec('E2-52b', 'CSV export courseId 25 digits', r, r.status === 400, `status=${r.status} bytes=${r.text.length} body=${JSON.stringify(r.text)}`);
const rs = [];
for (let i = 0; i < 6; i++) rs.push(await req('/api/admin/reports/learner-status/export?format=csv', { cookie: admin.cookie }));
rec('E2-58', '6 more exports in a minute: limit hit with coded Thai 429', rs.at(-1), rs.some((x) => x.status === 429 && code(x) === 'EXPORT_RATE_LIMITED'), rs.map((x) => x.status).join(','));
saveResults('e2-recheck');
