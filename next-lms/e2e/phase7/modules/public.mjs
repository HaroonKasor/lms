/*
 * Phase 7 — Public pages, contact, newsletter, cookie consent, cron credentials and admin page
 * gates (docs/testing/cases/public.md). Cron jobs are only run where they are idempotent on the
 * shared seed (the purge job would purge seeded demo-deleted-* users, so only its gate is live).
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk } from '../lib/harness.mjs';
import { req, session, sql, randIp, envValue, RUN } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const qaEmail = (k) => `qa-p7-${RUN}-${k}@example.test`;
const cron = () => ({ authorization: `Bearer ${envValue('CRON_SECRET')}` });
const groupId = async () => (await req('/api/groups', { cookie: await session('demo-admin') })).data.find((g) => g.code === 'INSTRUCTOR').id;
const ADMIN_PAGES = [
    ['0058', '0059', '/admin-dashboard/builder'], ['0062', '0063', '/admin-dashboard/connection'],
    ['0065', '0066', '/admin-dashboard/e-publication'], ['0070', '0071', '/admin-dashboard/group'], ['0075', '0076', '/admin-dashboard/report/lrs-viewer'],
    ['0077', '0078', '/admin-dashboard/learn/certificate-request'], ['0079', '0080', '/admin-dashboard/learn/learner-status'], ['0082x', '0082', '/admin-dashboard/group/create'],
    ['0083', '0084', '/admin-dashboard/learn/category'], ['0085', '0086', '/admin-dashboard/report/learner-status'], ['0087', '0088', '/admin-dashboard/learn/enrollment'],
    ['0089', '0090', '/admin-dashboard/learn/batch-enrollment'], ['0091', '0092', '/admin-dashboard/learn/certificate-template'], ['0093', '0094', '/admin-dashboard/report/examination-score'],
    ['0095', '0096', '/admin-dashboard/report/chat-analytics'], ['0097', '0098', '/admin-dashboard/report/attempt-report'], ['0099', '0100', '/admin-dashboard/report/cookie-consent'],
    ['0101', '0102', '/admin-dashboard/report/certificate-report'], ['0103', '0104', '/admin-dashboard/report/ai-insight-weekly'], ['0108', '0109', '/admin-dashboard/learn/course'],
    ['0110', '0111', '/admin-dashboard/report/chat-kb'], ['0112', '0113', '/admin-dashboard/report/audit-log'], ['0116', '0117', '/admin-dashboard/report/ai-feedback'],
    ['0118', '0119', '/admin-dashboard'], ['0126', '0127', '/admin-dashboard/manage-user/users'], ['0128', '0129', '/admin-dashboard/manage-user/import'], ['0130', '0131', '/admin-dashboard/manage-user/create'],
];
const PUBLIC_PAGES = [['0033', '/welcome'], ['0034', '/testimonials'], ['0035', '/terms'], ['0036', '/roadmap'], ['0040', '/assessment'], ['0041', '/'],
    ['0042', '/reset-password'], ['0043', '/register'], ['0044', '/home-courses'], ['0045', '/maintenance'], ['0046', '/forgot-password'], ['0047', '/products'],
    ['0049', '/pricing'], ['0050', '/features'], ['0051', '/privacy'], ['0052', '/contact'], ['0053', '/login'], ['0054', '/dev/ui'], ['0055', '/dev/shells'], ['0064', '/about']];

export default {
    name: 'public',
    catalogue: 'public.md',
    deleted: {
        'TC-PUB-0114': 'Page /admin-dashboard/learn/course/legacy was retired by the Phase 7 cleanup (308 → /admin-dashboard/learn/course); TC-PUB-0108 covers the target.',
        'TC-PUB-0115': 'Page /admin-dashboard/learn/course/legacy was retired by the Phase 7 cleanup (308 redirect); TC-PUB-0109 covers the gate of the target.',
    },
    mappedElsewhere: {
        'TC-PUB-0018': 'src/app/api/cron/purge-deleted-users/route.test.js — test("cron purges 31-day-old users, keeps newer users, caps batches at 100, and returns counts") (not run live: it would purge seeded demo-deleted-* users)',
        'TC-PUB-0012': 'src/lib/media/media.test.js — test("queue worker uses injected adapter and persists success") (not run live: the worker calls YouTube and changes seeded transcripts)',
    },
    async setup() {
        fx.onCleanup(async () => {
            await sql('DELETE FROM contact_messages WHERE email LIKE ?', [`qa-p7-${RUN}-%`]);
            await sql('DELETE FROM newsletter_subscribers WHERE email LIKE ?', [`qa-p7-${RUN}-%`]);
        });
        return {};
    },
    tests: [
        getOk('TC-PUB-0001', '/api/cookie-consent', 'anonymous', { check: (r) => ok(r.data.success && r.data.policyVersion, 'policyVersion'), expected: 'HTTP 200 `{success:true, policyVersion}`.' }),
        t('TC-PUB-0003', 'POST /api/cookie-consent records the choice and links it to the signed-in user', async () => {
            const u = await fx.learner('ck');
            const r = await req('/api/cookie-consent', { method: 'POST', cookie: u.cookie, body: { consent: { analytics: true, marketing: false } } });
            st(r, 200); eq(r.data.success, true, 'success'); ok(r.data.choice, 'choice');
            const row = (await sql('SELECT user_id u FROM cookie_consent_logs WHERE user_id=? ORDER BY id DESC LIMIT 1', [u.id]))[0];
            eq(row?.u, u.id, 'log row for the user');
            fx.onCleanup(() => sql('DELETE FROM cookie_consent_logs WHERE user_id=?', [u.id]));
        }, { role: 'Learner', expected: 'HTTP 200 `{success:true, choice, categories}`; a cookie_consent_logs row with the user id.' }),
        t('TC-PUB-0004', 'POST /api/cookie-consent without a consent object is rejected', async () => {
            const r = await req('/api/cookie-consent', { method: 'POST', raw: '"yes"', headers: { 'content-type': 'application/json' } });
            ok([400].includes(r.status), `status ${r.status}`);
        }, { role: 'Anonymous', type: 'validation', data: 'JSON string body `"yes"`', expected: 'HTTP 400; no log row.' }),

        getOk('TC-PUB-0007', '/api/contact/topics', 'anonymous', { check: (r) => ok(r.data.topics.some((x) => x.id === 'general'), 'general topic'), expected: 'HTTP 200 `{topics:[{id:"general",…}]}`.' }),
        getOk('TC-PUB-0008', '/api/contact', 'anonymous', { title: 'GET /api/contact returns the contact topics only (never stored messages)', check: (r) => { ok(Array.isArray(r.data.topics), 'topics'); ok(!/"email"|"message":/.test(r.text), 'no stored messages'); }, expected: 'HTTP 200 `{topics:[…]}`; no stored contact message, e-mail or name.' }),
        t('TC-PUB-0009', 'POST /api/contact stores a message', async () => {
            const email = qaEmail('contact');
            const r = await req('/api/contact', { method: 'POST', ip: randIp(), body: { topic: 'general', name: 'คิวเอ ติดต่อ', email, message: 'ข้อความทดสอบ qa-p7' } });
            st(r, 200); eq(r.data.success, true, 'success');
            eq((await sql('SELECT COUNT(*) n FROM contact_messages WHERE email=?', [email]))[0].n, 1, 'row');
        }, { role: 'Anonymous', expected: 'HTTP 200 `{success:true}`; one contact_messages row (IP stored only as a hash).' }),
        t('TC-PUB-0010', 'POST /api/contact rejects a 4-character message', async () => {
            st(await req('/api/contact', { method: 'POST', ip: randIp(), body: { topic: 'general', name: 'x', email: qaEmail('c2'), message: 'abcd' } }), 400, 'INVALID_MESSAGE');
        }, { role: 'Anonymous', type: 'boundary', data: 'message length 4 (min 5)', expected: 'HTTP 400 `INVALID_MESSAGE`; no row.' }),
        t('TC-PUB-0101', 'POST /api/contact rejects a name with a newline (header injection)', async () => {
            st(await req('/api/contact', { method: 'POST', ip: randIp(), body: { topic: 'general', name: 'a\r\nBcc: x@y', email: qaEmail('c3'), message: 'hello world' } }), 400, 'INVALID_NAME');
        }, { role: 'Anonymous', type: 'security', expected: 'HTTP 400 `INVALID_NAME`.' }),
        t('TC-PUB-0009R', 'POST /api/contact rate-limits the 6th message per IP', async () => {
            const ip = randIp(); let last; for (let i = 0; i < 6; i += 1) last = await req('/api/contact', { method: 'POST', ip, body: { topic: 'x' } });
            st(last, 429, 'RATE_LIMITED');
        }, { role: 'Anonymous', type: 'boundary', data: '6 posts, one IP (limit 5 / 10 min), invalid bodies so nothing is stored', expected: 'The 6th request is HTTP 429 `RATE_LIMITED`.' }),

        t('TC-PUB-0029', 'POST /api/newsletter/subscribe stores a subscription', async () => {
            const email = qaEmail('nl');
            const r = await req('/api/newsletter/subscribe', { method: 'POST', ip: randIp(), body: { email } });
            st(r, 200);
            eq((await sql('SELECT status FROM newsletter_subscribers WHERE email=?', [email]))[0]?.status, 'active', 'status');
        }, { role: 'Anonymous', expected: 'HTTP 200; newsletter_subscribers row with status `active`.' }),
        t('TC-PUB-0030', 'POST /api/newsletter/subscribe rejects a malformed e-mail', async () => {
            const r = await req('/api/newsletter/subscribe', { method: 'POST', ip: randIp(), body: { email: 'nope' } }); st(r, 400); eq(r.data.error, 'Invalid email format', 'legacy error');
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `{ "error": "Invalid email format" }`.' }),
        t('TC-PUB-0029R', 'POST /api/newsletter/subscribe rate-limits the 9th request', async () => {
            const ip = randIp(); const email = qaEmail('nlr'); let last;
            for (let i = 0; i < 9; i += 1) last = await req('/api/newsletter/subscribe', { method: 'POST', ip, body: { email } });
            st(last, 429);
        }, { role: 'Anonymous', type: 'boundary', data: '9 requests (limit 8 / 15 min)', expected: 'The 9th request is HTTP 429.' }),

        t('TC-PUB-0013', 'POST /api/cron/transcripts with a wrong secret is refused', async () => {
            st(await req('/api/cron/transcripts', { method: 'POST', headers: { authorization: 'Bearer wrong' }, body: {} }), 401);
        }, { role: 'Cron credential', type: 'validation', expected: 'HTTP 401; the queue is not processed.' }),
        t('TC-PUB-0014', 'POST /api/cron/transcripts without a cron credential is refused', async () => {
            st(await req('/api/cron/transcripts', { method: 'POST' }), 401);
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 (the route checks the cron Bearer secret; with no CRON_SECRET configured it answers 503); the job does not run.' }),
        t('TC-PUB-0016', 'GET /api/cron/purge-deleted-users with an admin session but no cron secret is refused', async () => {
            st(await req('/api/cron/purge-deleted-users', { cookie: await session('demo-admin') }), 401, 'UNAUTHORIZED');
        }, { role: 'Admin', type: 'permission', expected: 'HTTP 401 `UNAUTHORIZED` (a session is not a cron credential); nothing is purged.' }),
        t('TC-PUB-0017', 'GET /api/cron/purge-deleted-users without a cron credential is refused', async () => {
            st(await req('/api/cron/purge-deleted-users', { method: 'GET' }), 401);
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 (the route checks the cron Bearer secret; with no CRON_SECRET configured it answers 503); the job does not run.' }),
        t('TC-PUB-0020', 'POST /api/cron/purge-deleted-users without a cron credential is refused', async () => {
            st(await req('/api/cron/purge-deleted-users', { method: 'POST' }), 401);
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 (the route checks the cron Bearer secret; with no CRON_SECRET configured it answers 503); the job does not run.' }),
        t('TC-PUB-0102', 'POST /api/cron/purge-deleted-users with a same-length wrong secret is refused', async () => {
            const wrong = 'x'.repeat(envValue('CRON_SECRET').length || 32);
            st(await req('/api/cron/purge-deleted-users', { method: 'POST', headers: { authorization: `Bearer ${wrong}` } }), 401, 'UNAUTHORIZED');
        }, { role: 'Cron credential', type: 'security', expected: 'HTTP 401 `UNAUTHORIZED` (constant-time comparison); nothing is purged.' }),
        getOk('TC-PUB-0022', '/api/health', 'anonymous'),
        t('TC-PUB-0023', 'GET /api/cron/enrollment-expiry-reminders with an admin session but no secret is refused', async () => {
            st(await req('/api/cron/enrollment-expiry-reminders', { cookie: await session('demo-admin') }), 401);
        }, { role: 'Admin', type: 'permission', expected: 'HTTP 401 `{ "error": "Unauthorized" }`.' }),
        t('TC-PUB-0024', 'GET /api/cron/enrollment-expiry-reminders without a cron credential is refused', async () => {
            st(await req('/api/cron/enrollment-expiry-reminders', { method: 'GET' }), 401);
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 (the route checks the cron Bearer secret; with no CRON_SECRET configured it answers 503); the job does not run.' }),
        t('TC-PUB-0025', 'POST /api/cron/enrollment-expiry-reminders with the cron secret runs (or throttles) the sweep', async () => {
            ok(envValue('CRON_SECRET'), 'CRON_SECRET configured');
            const r = await req('/api/cron/enrollment-expiry-reminders', { method: 'POST', headers: cron() });
            st(r, 200); eq(r.data.success, true, 'success'); eq(r.data.force, false, 'not forced');
        }, { role: 'Cron credential', data: 'Bearer CRON_SECRET from .env.local (never printed); not forced, so the app’s own throttle applies', expected: 'HTTP 200 `{success:true, force:false}` (ran, or `skipped:true, reason:"throttled"`).' }),
        t('TC-PUB-0027', 'POST /api/cron/enrollment-expiry-reminders without a cron credential is refused', async () => {
            st(await req('/api/cron/enrollment-expiry-reminders', { method: 'POST' }), 401);
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 (the route checks the cron Bearer secret; with no CRON_SECRET configured it answers 503); the job does not run.' }),

        ...PUBLIC_PAGES.map(([n, p]) => pageRenders(`TC-PUB-${n}`, p, 'anonymous', { title: `Page ${p} renders for Anonymous` })),
        t('TC-PUB-0039', 'Page /launch answers 404 while TinCan is disabled', async () => { st(await req('/launch'), 404); }, { role: 'Anonymous', type: 'UI error', expected: 'HTTP 404 (TinCan feature flag off; proxy short-circuits).' }),
        t('TC-PUB-0060', 'Page /admin-dashboard/content answers 404 while TinCan is disabled', async () => { st(await req('/admin-dashboard/content', { cookie: await session('demo-admin') }), 404); }, { role: 'Admin', type: 'UI error', expected: 'HTTP 404 (TinCan feature flag off).' }),
        t('TC-PUB-0061', 'Page /admin-dashboard/content answers 404 to Anonymous while TinCan is disabled', async () => { st(await req('/admin-dashboard/content'), 404); }, { role: 'Anonymous', type: 'UI permission', expected: 'HTTP 404 before any page code runs (feature off); no admin content.' }),
        t('TC-PUB-0081', 'Page /admin-dashboard/group/create redirects Admin to the group list (groups are fixed)', async () => {
            const r = await req('/admin-dashboard/group/create', { cookie: await session('demo-admin') }); st(r, 307); eq(new URL(r.headers.get('location'), 'http://x').pathname, '/admin-dashboard/group', 'location');
        }, { role: 'Admin', type: 'UI positive', expected: 'HTTP 307 to `/admin-dashboard/group` (role groups are fixed; the API refuses new groups).' }),
        pageRenders('TC-PUB-0037', '/assessment/office-skills-assessment', 'anonymous', { title: 'Page /assessment/[slug] renders the seeded assessment' }),
        pageRenders('TC-PUB-0038', '/assessment/missing-slug', 'anonymous', { status: 404, title: 'Page /assessment/[slug] handles missing target' }),
        pageRenders('TC-PUB-0048', '/lrs/l/section', 'anonymous', { title: 'Page /lrs/l/section renders for Anonymous' }),
        pageRenders('TC-PUB-0056', '/dev/shells/learner', 'anonymous', { title: 'Page /dev/shells/[shell] renders in development' }),
        pageRenders('TC-PUB-0057', '/dev/shells/missing-shell', 'anonymous', { status: 404, title: 'Page /dev/shells/[shell] handles missing target' }),
        ...ADMIN_PAGES.flatMap(([a, g, p]) => [...(a.endsWith('x') ? [] : [pageRenders(`TC-PUB-${a}`, p, 'admin', { title: `Page ${p} renders for Admin` })]), pageGate(`TC-PUB-${g}`, p, 'anonymous')]),
        t('TC-PUB-0067', 'Page /admin-dashboard/group/[id] renders a seeded group for Admin', async () => {
            st(await req(`/admin-dashboard/group/${await groupId()}`, { cookie: await session('demo-admin') }), 200);
        }, { role: 'Admin', type: 'UI positive', expected: 'HTTP 200 for the INSTRUCTOR system group.' }),
        pageGate('TC-PUB-0068', '/admin-dashboard/group/[id]', 'anonymous'),
        pageRenders('TC-PUB-0069', '/admin-dashboard/group/999999999', 'admin', { status: 404, title: 'Page /admin-dashboard/group/[id] handles missing target' }),
        t('TC-PUB-0072', 'Page /admin-dashboard/group/edit/[id] redirects Admin to the group page', async () => {
            const r = await req(`/admin-dashboard/group/edit/${await groupId()}`, { cookie: await session('demo-admin') });
            st(r, [307, 308]); ok(new URL(r.headers.get('location'), 'http://x').pathname.startsWith('/admin-dashboard/group'), 'location');
        }, { role: 'Admin', type: 'UI positive', expected: 'HTTP 307 to the group page (legacy edit URL).' }),
        pageGate('TC-PUB-0073', '/admin-dashboard/group/edit/[id]', 'anonymous'),
        t('TC-PUB-0074', 'Page /admin-dashboard/group/edit/[id] with an unknown id still only redirects', async () => {
            const r = await req('/admin-dashboard/group/edit/999999999', { cookie: await session('demo-admin') });
            st(r, [307, 308]); ok(new URL(r.headers.get('location'), 'http://x').pathname.startsWith('/admin-dashboard/group'), 'location');
        }, { role: 'Admin', type: 'UI error', expected: 'HTTP 307 to the group area; the target page answers the unknown id (TC-PUB-0069).' }),
        pageRenders('TC-PUB-0105', '/admin-dashboard/learn/course/46/rounds', 'admin', { title: 'Page /admin-dashboard/learn/course/[id]/rounds renders for Admin' }),
        pageGate('TC-PUB-0106', '/admin-dashboard/learn/course/[id]/rounds', 'anonymous'),
        pageRenders('TC-PUB-0107', '/admin-dashboard/learn/course/999999999/rounds', 'admin', { status: 404, title: 'Page /admin-dashboard/learn/course/[id]/rounds handles missing target' }),
        pageRenders('TC-PUB-0120', '/admin-dashboard/manage-user/users/38', 'admin', { title: 'Page /admin-dashboard/manage-user/users/[id] renders a user for Admin' }),
        pageGate('TC-PUB-0121', '/admin-dashboard/manage-user/users/[id]', 'anonymous'),
        pageRenders('TC-PUB-0122', '/admin-dashboard/manage-user/users/999999999', 'admin', { status: 404, title: 'Page /admin-dashboard/manage-user/users/[id] handles missing target' }),
        pageRenders('TC-PUB-0123', '/admin-dashboard/manage-user/users/38/edit', 'admin', { title: 'Page /admin-dashboard/manage-user/users/[id]/edit renders for Admin' }),
        pageGate('TC-PUB-0124', '/admin-dashboard/manage-user/users/[id]/edit', 'anonymous'),
        pageRenders('TC-PUB-0125', '/admin-dashboard/manage-user/users/999999999/edit', 'admin', { status: 404, title: 'Page /admin-dashboard/manage-user/users/[id]/edit handles missing target' }),
        pageGate('TC-PUB-0103L', '/admin-dashboard/manage-user/users', 'learner', { title: 'Page /admin-dashboard/manage-user/users sends a Learner to /dashboard' }),
    ],
};
