/*
 * QA round 9 / E: newsletter, cookie consent, health, report export, media upload
 * of an invalid file, publish of an ARCHIVED assessment.
 */
import fs from 'node:fs';
import path from 'node:path';
import { req, rec, saveResults, mkUserLoggedIn, mkCourse, enrol, sql, one, ex, leaks, RUN, TAG, trackAssessment } from './lib.mjs';
import { envValue } from '../phase7/lib/core.mjs';

const code = (r) => r.data?.error?.code ?? r.data?.code;
const thai = (s) => /[฀-๿]/.test(String(s || ''));
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}${code(r) ? ':' + code(r) : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const admin = await mkUserLoggedIn('eadm', { roles: ['ADMIN'] });
const learner = await mkUserLoggedIn('el');

/* newsletter */
const NL = '/api/newsletter/subscribe';
const em = `qa-r9-${RUN}-nl@example.test`;
for (const [id, body, want, wcode] of [
    ['E-01', { email: 'not-an-email' }, 400, 'INVALID_EMAIL'],
    ['E-02', { email: '' }, 400, 'INVALID_EMAIL'],
    ['E-03', { email: `${'a'.repeat(320)}@x.io` }, 400, 'INVALID_EMAIL'],
    ['E-04', { email: em, source: '<b>x</b>' }, 400, 'INVALID_SOURCE'],
    ['E-05', { email: em, source: 'footer"><script>' }, 400, 'INVALID_SOURCE'],
    ['E-06', { email: em, source: { a: 1 } }, 400, 'INVALID_SOURCE'],
    ['E-07', { email: ['x@y.io'] }, 400, 'INVALID_EMAIL'],
]) {
    const r = await req(NL, { method: 'POST', body });
    rec(id, `newsletter ${JSON.stringify(body).slice(0, 50)}`, r, r.status === want && code(r) === wcode && thai(r.data?.error) && !leaks(r), ex(r, 120));
}
let r = await req(NL, { method: 'POST', raw: 'email=x', headers: { 'content-type': 'text/plain' } });
rec('E-08', 'newsletter wrong content-type', r, [400, 415].includes(r.status) && code(r) === 'INVALID_JSON' && thai(r.data?.error), ex(r, 100));
r = await req(NL, { method: 'POST', body: { email: em, source: 'footer' } });
const r2 = await req(NL, { method: 'POST', body: { email: em.toUpperCase(), source: 'footer' } });
let rows = await sql('SELECT status, source FROM newsletter_subscribers WHERE email=?', [em]);
rec('E-09', 'subscribe then repeat (upper case): same answer, one row', `${r.status}/${r2.status}`, r.status === 200 && r2.status === 200 && r.text === r2.text && rows.length === 1, `rows=${JSON.stringify(rows)} body=${ex(r, 80)}`);
const em2 = `qa-r9-${RUN}-nl2@example.test`;
const rs = await Promise.all(Array.from({ length: 6 }, () => req(NL, { method: 'POST', body: { email: em2, source: 'footer' } })));
rows = await sql('SELECT status FROM newsletter_subscribers WHERE email=?', [em2]);
rec('E-10', '6 concurrent subscriptions of one email', JSON.stringify(tally(rs)), rs.every((x) => x.status === 200) && rows.length === 1, `rows=${JSON.stringify(rows)}`);
await sql("UPDATE newsletter_subscribers SET status='unsubscribed', unsubscribed_at=NOW() WHERE email=?", [em2]).catch(() => {});
const rs2 = await Promise.all(Array.from({ length: 4 }, () => req(NL, { method: 'POST', body: { email: em2, source: 'footer' } })));
rows = await sql('SELECT status, unsubscribed_at u FROM newsletter_subscribers WHERE email=?', [em2]);
rec('E-11', '4 concurrent re-subscriptions after unsubscribe: one active row', JSON.stringify(tally(rs2)), rs2.every((x) => x.status === 200) && rows.length === 1 && rows[0].status !== 'unsubscribed', `rows=${JSON.stringify(rows)}`);
const NET = '203.0.113.196';
const rl = [];
for (let i = 0; i < 9; i += 1) rl.push(await req(NL, { method: 'POST', xff: NET, body: { email: `qa-r9-${RUN}-rl${i}@example.test` } }));
rec('E-12', 'newsletter rate limit (8 per 15 min per network)', rl[8].status, rl[8].status === 429 && code(rl[8]) === 'RATE_LIMITED' && thai(rl[8].data?.error) && rl[8].headers.get('retry-after'), JSON.stringify(tally(rl)));

/* cookie consent */
const CC = '/api/cookie-consent';
for (const [id, body, want] of [
    ['E-20', { choice: 'all', categories: { analytics: false, marketing: true } }, 400],
    ['E-21', { choice: 'essential', categories: { analytics: true } }, 400],
    ['E-22', { choice: 'custom', categories: { necessary: false } }, 400],
    ['E-23', { choice: 'custom', categories: { analytics: 'yes' } }, 400],
    ['E-24', { choice: 'bogus' }, 400],
    ['E-25', { consent: [1, 2] }, 400],
    ['E-26', { choice: 'all', categories: { analytics: true, marketing: true }, source: 'evil' }, 400],
    ['E-27', { choice: 'all', categories: { analytics: true, marketing: true }, policyVersion: 'v-old' }, 400],
    ['E-28', { choice: 'all', categories: { analytics: true, marketing: true }, version: -1 }, 400],
    ['E-29', { choice: 'essential', categories: { analytics: false, marketing: false } }, 200],
]) {
    r = await req(CC, { method: 'POST', body });
    rec(id, `cookie-consent ${JSON.stringify(body).slice(0, 60)}`, r, r.status === want && (want === 200 || code(r) === 'CONSENT_PAYLOAD_INVALID') && !leaks(r), ex(r, 110));
}
r = await req(CC, { method: 'POST', raw: JSON.stringify({ choice: 'all', pad: 'x'.repeat(5000) }), headers: { 'content-type': 'application/json' } });
rec('E-30', 'cookie-consent 5 KB body', r, r.status === 413, ex(r, 80));

/* health */
r = await req('/api/health');
rec('E-40', 'health anonymous: minimal body', r, r.status === 200 && !('checks' in (r.data || {})) && !/mail|smtp|database|uptime/i.test(r.text), `keys=${Object.keys(r.data || {}).join(',')}`);
r = await req('/api/health?details=1');
rec('E-41', 'health details anonymous', r, r.status === 401 && code(r) === 'UNAUTHORIZED', ex(r, 100));
r = await req('/api/health?details=1', { cookie: learner.cookie });
rec('E-42', 'health details learner', r, r.status === 403 && code(r) === 'FORBIDDEN', ex(r, 100));
r = await req('/api/health?details=1', { cookie: admin.cookie });
rec('E-43', 'health details admin', r, r.status === 200 && r.data?.checks?.database?.ok === true, `keys=${Object.keys(r.data || {}).join(',')} checks=${Object.keys(r.data?.checks || {}).join(',')}`);
r = await req('/api/health', { method: 'HEAD' });
rec('E-44', 'health HEAD', r, r.status === 200 || r.status === 405, '');

/* report export */
const cId = await mkCourse({});
await enrol(learner.id, cId);
r = await req(`/api/admin/reports/learner-status/export?format=csv&courseId=${cId}`, { cookie: admin.cookie });
rec('E-50', 'admin CSV export of a qa course', r, r.status === 200 && /text\/csv/.test(r.headers.get('content-type') || '') && r.text.split('\n').length >= 2, `ct=${r.headers.get('content-type')} lines=${r.text.split('\n').length} disp=${r.headers.get('content-disposition')}`);
for (const [id, qs] of [['E-51', `format=csv&courseId=abc`], ['E-52', `format=csv&courseId=${'9'.repeat(25)}`], ['E-53', 'format=csv&dateFrom=2026-13-40'], ['E-54', 'format=pdf'], ['E-55', 'format=csv&sort=__proto__:asc'], ['E-56', 'format=csv&status=%27%20OR%201=1']]) {
    r = await req(`/api/admin/reports/learner-status/export?${qs}`, { cookie: admin.cookie });
    rec(id, `export ${qs.slice(0, 40)}`, r, r.status === 400 && Boolean(code(r)) && !leaks(r) && !/P20\d\d/.test(r.text), ex(r, 110));
}
r = await req('/api/admin/reports/nope/export?format=csv', { cookie: admin.cookie });
rec('E-57', 'export unknown report', r, [400, 404].includes(r.status) && !leaks(r), ex(r, 100));
r = await req(`/api/admin/reports/learner-status/export?format=csv&courseId=${cId}`, { cookie: learner.cookie });
rec('E-58', 'export as learner', r, r.status === 403, ex(r, 80));
r = await req(`/api/admin/reports/learner-status?courseId=${cId}&includeEmail=1`, { cookie: admin.cookie });
rec('E-59', 'admin report JSON of qa course', r, r.status === 200 && (r.data?.items || []).length === 1, `items=${(r.data?.items || []).length}`);

/* media upload of an invalid tiny file */
const dir = path.resolve(process.cwd(), String(envValue('MEDIA_STORAGE_DIR') || 'storage/media'));
const filesBefore = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
const auditBefore = Number((await one('SELECT COALESCE(MAX(id),0) m FROM learning_assets')).m);
const itemsBefore = Number((await one('SELECT COALESCE(MAX(id),0) m FROM media_items')).m);
for (const [id, body, ct] of [['E-60', Buffer.from('not an mp4 file'), 'video/mp4'], ['E-61', Buffer.from('<html><script>alert(1)</script></html>'), 'video/mp4'], ['E-62', Buffer.alloc(0), 'video/mp4']]) {
    r = await req('/api/admin/media/items/upload', { method: 'POST', cookie: admin.cookie, raw: body, headers: { 'content-type': ct, 'x-media-title': `${TAG}-bad` } });
    rec(id, `media upload invalid file (${body.length} bytes)`, r, r.status >= 400 && r.status < 500 && Boolean(code(r)) && thai(r.data?.error?.message) && !leaks(r), ex(r, 120));
}
const auditAfter = await sql("SELECT id, LEFT(CAST(metadata_json AS CHAR), 120) m FROM learning_assets WHERE id > ?", [auditBefore]).catch(async () => sql('SELECT id FROM learning_assets WHERE id > ?', [auditBefore]));
const itemsAfter = Number((await one('SELECT COALESCE(MAX(id),0) m FROM media_items')).m);
const filesAfter = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
rec('E-63', 'invalid uploads: no audit row, no media item, no stray file', auditAfter.length, auditAfter.length === 0 && itemsAfter === itemsBefore && filesAfter === filesBefore, `audit rows=${auditAfter.length} items ${itemsBefore}->${itemsAfter} files ${filesBefore}->${filesAfter}`);
r = await req('/api/admin/media/items/upload', { method: 'POST', cookie: learner.cookie, raw: Buffer.from('x'), headers: { 'content-type': 'video/mp4', 'x-media-title': 'x' } });
rec('E-64', 'media upload as learner', r, r.status === 403, ex(r, 80));

/* assessment publish of ARCHIVED */
const a = await sql("INSERT INTO assessments (slug, title, status, updated_at) VALUES (?, ?, 'ARCHIVED', NOW())", [`qa-r9-${RUN}-arch`, `${TAG} archived`]);
trackAssessment(a.insertId);
r = await req(`/api/admin/assessments/${a.insertId}/publish`, { method: 'POST', cookie: admin.cookie, body: {} });
const st = (await one('SELECT status s FROM assessments WHERE id=?', [a.insertId])).s;
rec('E-70', 'publish an ARCHIVED assessment', r, r.status === 409 && code(r) === 'ASSESSMENT_ARCHIVED' && st === 'ARCHIVED', `${ex(r, 120)} status=${st}`);
saveResults('e-misc');
