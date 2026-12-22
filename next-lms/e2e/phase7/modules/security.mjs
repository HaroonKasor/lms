/*
 * Phase 7 — Cross-cutting security checks (docs/testing/cases/security.md).
 * Inert payloads only; every target is either refused before data access or a QA-P7 fixture.
 */
import { t, ok, eq, st, cleanError } from '../lib/harness.mjs';
import { req, session, randIp, secretKeys, errCode } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const MARK = '<script>alert(7)</script>';

export default {
    name: 'security',
    catalogue: 'security.md',
    async setup() { return { admin: await session('demo-admin'), course: await fx.course() }; },
    tests: [
        t('TC-SEC-0001', 'Coded client errors carry no stack trace, SQL or secret', async () => {
            const cases = [
                await req('/api/auth/login', { method: 'POST', ip: randIp(), raw: '{"username":', headers: { 'content-type': 'application/json' } }),
                await req('/api/enrollments/abc/cancel', { method: 'POST', cookie: await session('demo-learner'), body: {} }),
                await req('/api/certificates/verify/x'),
            ];
            eq(cases.map((r) => r.status).join(','), '400,400,404', 'statuses');
            eq(errCode(cases[0]), 'INVALID_JSON', 'invalid JSON code');
            for (const r of cases) { cleanError(r); ok(r.data?.error?.code && r.data?.error?.message, `coded envelope: ${r.text.slice(0, 80)}`); }
        }, { role: 'Anonymous / Learner', type: 'security', data: 'truncated JSON to login; non-numeric enrolment id; malformed certificate code', expected: 'HTTP 400 `INVALID_JSON`, 400 `INVALID_ID`, 404 `NOT_FOUND`, each `{error:{code,message}}` with no stack, SQL, file path or secret.' }),

        t('TC-SEC-0002', 'Another instructor cannot read an admin-owned course (IDOR)', async ({ s }) => {
            const i = await fx.instructor('sec');
            const r = await req(`/api/admin/courses/${s.course.id}`, { cookie: i.cookie });
            st(r, 403, 'COURSE_FORBIDDEN');
            ok(!r.text.includes(s.course.code), 'no course data in the denial');
            st(await req(`/api/admin/courses/${s.course.id}`, { method: 'PATCH', cookie: i.cookie, body: { title: 'hijack' } }), 403, 'COURSE_FORBIDDEN');
        }, { role: 'Other instructor', type: 'permission', data: 'QA-P7 course created by demo-admin; fresh qa instructor', expected: 'GET and PATCH → HTTP 403 `COURSE_FORBIDDEN`; the body does not contain the course code.' }),

        t('TC-SEC-0003', 'Cross-site mutation is refused (Origin check + SameSite session cookie)', async () => {
            const u = await fx.learner('csrf');
            st(await req('/api/enroll/qr', { method: 'POST', cookie: u.cookie, headers: { origin: 'https://attacker.example' }, body: { token: 'x' } }), 403, 'CROSS_SITE_REQUEST');
            const l = await (await import('../lib/core.mjs')).login(u.username, u.password);
            const sc = l.setCookie.find((c) => c.startsWith('lms_session='));
            ok(/SameSite=(Lax|Strict)/i.test(sc), 'session cookie SameSite');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 403 `CROSS_SITE_REQUEST` for a foreign Origin; the session cookie is `SameSite=Lax` so browsers do not send it on cross-site POSTs.' }),

        t('TC-SEC-0004', 'Proxy rate limit: the 31st /api/auth/register request from one IP is refused', async () => {
            const ip = randIp(); let last;
            for (let i = 0; i < 31; i += 1) last = await req('/api/auth/register', { method: 'POST', ip, body: { email: 'not-an-email' } });
            st(last, 429); eq(last.data?.error, 'Too many requests', 'legacy body'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '31 invalid registrations from one X-Forwarded-For address (nothing is created)', expected: 'The 31st request is HTTP 429 `{ "error": "Too many requests" }` with a positive `Retry-After`.' }),

        t('TC-SEC-0005', 'Reflected input is escaped (search page and JSON errors)', async () => {
            const page = await req(`/search?q=${encodeURIComponent(MARK)}`);
            ok([200, 404].includes(page.status), `search page ${page.status}`);
            ok(!page.text.includes(MARK), 'raw <script> marker reflected in HTML');
            const api = await req(`/api/search?q=${encodeURIComponent(MARK)}`, { cookie: await session('demo-learner') });
            ok(api.status < 500, `search api ${api.status}`);
            ok(!/<script>alert\(7\)<\/script>/.test(api.headers.get('content-type')?.includes('html') ? api.text : ''), 'no HTML reflection');
        }, { role: 'Anonymous', type: 'security', data: `q=${MARK}`, expected: 'The page never contains the raw `<script>` marker (escaped or dropped); the API answers below 500 with JSON.' }),

        t('TC-SEC-0101', 'Baseline security headers on pages and APIs', async () => {
            const page = await req('/');
            eq(page.headers.get('x-content-type-options'), 'nosniff', 'page nosniff');
            ok(/SAMEORIGIN|DENY/i.test(page.headers.get('x-frame-options') || '') || /frame-ancestors/.test(page.headers.get('content-security-policy') || ''), 'clickjacking protection');
            ok(page.headers.get('referrer-policy'), 'referrer-policy');
            ok(!page.headers.get('x-powered-by'), `x-powered-by present: ${page.headers.get('x-powered-by')}`);
            const api = await req('/api/health');
            eq(api.headers.get('x-content-type-options'), 'nosniff', 'api nosniff');
        }, { role: 'Anonymous', type: 'security', bug: 'P7-BUG-005', expected: 'Pages: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (or CSP frame-ancestors), `Referrer-Policy`, and no `X-Powered-By`. APIs: nosniff.' }),

        t('TC-SEC-0102', 'HEAD, trailing slash and method-override do not bypass the admin gate', async () => {
            st(await req('/api/admin/stats', { method: 'HEAD' }), 401);
            const slash = await req('/api/admin/stats/');
            ok([401, 308].includes(slash.status), `trailing slash ${slash.status}`);
            const learner = await session('demo-learner');
            st(await req('/api/admin/stats', { cookie: learner, headers: { 'x-http-method-override': 'GET', 'x-middleware-subrequest': 'middleware' } }), 403);
            st(await req('/api/admin/users/1', { method: 'POST', cookie: learner, headers: { 'x-http-method-override': 'DELETE' }, body: {} }), [403, 405]);
        }, { role: 'Anonymous / Learner', type: 'permission', expected: 'HEAD anonymous → 401; trailing slash → 401 or 308 (never 200); learner with `X-HTTP-Method-Override` / `x-middleware-subrequest` → 403.' }),

        t('TC-SEC-0103', 'Oversized JSON bodies are refused with 413 before parsing', async () => {
            const big = JSON.stringify({ username: 'x'.repeat(70 * 1024), password: 'y' });
            st(await req('/api/auth/login', { method: 'POST', ip: randIp(), raw: big, headers: { 'content-type': 'application/json' } }), 413, 'PAYLOAD_TOO_LARGE');
        }, { role: 'Anonymous', type: 'security', data: '70 KB JSON body (limit 64 KB)', expected: 'HTTP 413 `PAYLOAD_TOO_LARGE`.' }),

        t('TC-SEC-0104', 'SQL metacharacters in search/filter input are treated as data', async () => {
            const inj = "' OR 1=1 -- ";
            const a = await req(`/api/catalog/courses?q=${encodeURIComponent(inj)}`, { ip: randIp() });
            ok(a.status === 200, `catalog ${a.status}`);
            const admin = await session('demo-admin');
            const b = await req(`/api/users?q=${encodeURIComponent(inj)}&page=1&pageSize=5`, { cookie: admin });
            st(b, 200);
            const n = Array.isArray(b.data?.users) ? b.data.users.length : Array.isArray(b.data?.items) ? b.data.items.length : (Array.isArray(b.data) ? b.data.length : 0);
            eq(n, 0, 'injected filter matches no user');
        }, { role: 'Anonymous / Admin', type: 'security', data: `q=${"' OR 1=1 -- "}`, expected: 'HTTP 200 with no rows matched by the injected predicate; never 500.' }),

        t('TC-SEC-0105', 'Path traversal in file-serving routes is refused', async () => {
            const a = await req('/api/uploads/image?file=..%2F..%2F.env.local', { cookie: await session('demo-learner') });
            // The route answers 400/404 or its placeholder image; never a file outside the upload root.
            ok([400, 404].includes(a.status) || (a.status === 200 && /^image\//.test(a.headers.get('content-type') || '')), `uploads ${a.status} ${a.headers.get('content-type')}`); ok(!/DATABASE_URL|SESSION_SECRET/.test(a.text), 'env content leaked');
            const b = await req('/api/course-covers/1/..%2F..%2F..%2F.env.local', { cookie: await session('demo-learner') });
            ok([400, 404].includes(b.status), `course-covers ${b.status}`); ok(!/DATABASE_URL|SESSION_SECRET/.test(b.text), 'env content leaked');
            const c = await req('/.env.local');
            ok(c.status === 404 && !/DATABASE_URL/.test(c.text), `/.env.local ${c.status}`);
        }, { role: 'Learner', type: 'security', expected: 'Each answers 400/404 (the image route may answer its placeholder image); no file outside the upload roots and no `.env.local` content is returned.' }),

        t('TC-SEC-0106', 'GET /api/health discloses no configuration or secrets', async () => {
            const r = await req('/api/health');
            st(r, 200);
            ok(!/DATABASE_URL|mysql:\/\/|SESSION_SECRET|SMTP_PASS|password/i.test(r.text), 'secret-looking content');
            eq(secretKeys(r.data).length, 0, 'secret keys');
        }, { role: 'Anonymous', type: 'security', expected: 'HTTP 200 health JSON with no connection strings, secrets or password fields.' }),

        t('TC-SEC-0107', 'A forged / tampered session cookie is rejected', async () => {
            const cookie = await session('demo-learner');
            const forged = cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
            st(await req('/api/auth/me', { cookie: forged }), 401);
            st(await req('/api/admin/stats', { cookie: 'lms_session=eyJhbGciOiJub25lIn0.eyJ1aWQiOjM2LCJyb2xlIjoiYWRtaW4ifQ.' }), 401);
        }, { role: 'Anonymous', type: 'security', data: 'signature with one character changed; unsigned alg=none admin token', expected: 'Both HTTP 401; no admin data.' }),

        t('TC-SEC-0108', 'Role change ends the target user’s existing sessions', async ({ s }) => {
            const u = await fx.learner('rv');
            st(await req('/api/auth/me', { cookie: u.cookie }), 200);
            st(await req(`/api/users?id=${u.id}`, { method: 'PUT', cookie: s.admin, body: { role: 'INSTRUCTOR' } }), 200);
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
        }, { role: 'Admin', type: 'security', expected: 'After `PUT /api/users {role:"INSTRUCTOR"}` the user’s old cookie → HTTP 401 (tokenVersion incremented).' }),

        t('TC-SEC-0109', 'TinCan/xAPI endpoints are closed while TinCan is disabled', async () => {
            const r = await req('/api/xapi/statements', { cookie: await session('demo-learner') });
            st(r, 404);
        }, { role: 'Learner', type: 'security', expected: 'HTTP 404 (feature flag off); no statement data.' }),
    ],
};
