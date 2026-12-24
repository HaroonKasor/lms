// Required environment variables: DEMO_PASSWORD, QA_CHANGED_PASSWORD, QA_WRONG_PASSWORD.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD is required.');
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_WRONG_PASSWORD = process.env.QA_WRONG_PASSWORD;
if (!QA_WRONG_PASSWORD) throw new Error('QA_WRONG_PASSWORD is required.');
/*
 * Phase 7 — Authentication (docs/testing/cases/authentication.md).
 * Throwaway qa-p7 accounts only; demo-* accounts are only logged in (read).
 */
import { t, ok, eq, st, cleanError, perm, pageRenders } from '../lib/harness.mjs';
import { req, login, session, randIp, mailFor, linksIn, one, sql, QA_PW, RUN, cookieFrom, envValue } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

let regSeq = 0;
/** Register through the public API (unverified) and remember it for cleanup. */
async function register(extra = {}) {
    regSeq += 1;
    const email = `qa-p7-${RUN}-reg${regSeq}@example.test`;
    const since = Date.now();
    const r = await req('/api/auth/register', { method: 'POST', ip: randIp(), body: { email, password: QA_PW, fullName: `คิวเอ สมัคร ${regSeq}`, ...extra } });
    const row = await poll(() => one('SELECT id, username, email_verified v FROM users WHERE email=?', [email]));
    if (row) fx._created.users.push({ id: row.id, username: row.username, email, password: QA_PW });
    return { email, since, r, row };
}
async function poll(fn, ms = 8000) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await new Promise((x) => setTimeout(x, 150)); } return v; }
async function verifyToken(email, since) {
    const mails = await mailFor(email, { since });
    const link = mails.flatMap(linksIn).find((u) => /verify-email\?token=/.test(u));
    return link ? new URL(link).searchParams.get('token') : null;
}
async function resetToken(email, since) {
    const mails = await mailFor(email, { since });
    const link = mails.flatMap(linksIn).find((u) => /reset-password/.test(u) && /token=/.test(u));
    return link ? new URL(link).searchParams.get('token') : null;
}
const flood = async (n, fn) => { let last; for (let i = 0; i < n; i += 1) last = await fn(i); return last; };

export default {
    name: 'auth',
    catalogue: 'authentication.md',
    deleted: {
        'TC-AUTH-0005': 'GET /api/auth/seed was removed by the Phase 7 backend cleanup (route answers 404); nothing to test.',
        'TC-AUTH-0006': 'POST /api/auth/seed was removed by the Phase 7 backend cleanup (route answers 404); nothing to test.',
    },
    tests: [
        perm('TC-AUTH-0018', 'GET', '/api/auth/me', 'anonymous'),

        t('TC-AUTH-0015', 'POST /api/auth/register creates an unverified account and mails a verification link', async () => {
            const { r, row, email, since } = await register();
            st(r, 200); eq(r.data?.success, true, 'success'); eq(r.data?.verificationRequired, true, 'verificationRequired');
            ok(!cookieFrom(r.setCookie), 'register must not log the caller in');
            ok(row && row.v === 0, `user row with email_verified=0 (got ${JSON.stringify(row)})`);
            ok(await verifyToken(email, since), 'verification mail with a verify-email?token= link');
        }, { role: 'Anonymous', type: 'positive', data: 'new e-mail qa-p7-<run>-regN@example.test, password policy-valid', expected: 'HTTP 200 `{success:true, verificationRequired:true}`, no session cookie; a users row exists with email_verified=0; Mailpit receives a verification link.' }),

        t('TC-AUTH-0016', 'POST /api/auth/register rejects a malformed e-mail', async () => {
            const email = `bad-${RUN}`;
            const r = await req('/api/auth/register', { method: 'POST', ip: randIp(), body: { email, password: QA_PW } });
            st(r, 400, 'INVALID_EMAIL'); eq(r.data?.error?.field, 'email', 'field'); cleanError(r);
            eq((await one('SELECT COUNT(*) n FROM users WHERE email=?', [email])).n, 0, 'rows created');
        }, { role: 'Anonymous', type: 'validation', data: '`{"email":"bad-<run>","password":"…"}`', expected: 'HTTP 400 `INVALID_EMAIL`, `field:"email"`; no users row is created.' }),

        t('TC-AUTH-0102', 'POST /api/auth/register rejects a password without digits (policy)', async () => {
            const r = await req('/api/auth/register', { method: 'POST', ip: randIp(), body: { email: `qa-p7-${RUN}-pw@example.test`, password: 'abcdefgh' } });
            st(r, 400, 'INVALID_PASSWORD'); eq(r.data?.error?.field, 'password', 'field');
        }, { role: 'Anonymous', type: 'validation', data: 'password `abcdefgh` (EP: letters only)', expected: 'HTTP 400 `INVALID_PASSWORD`, `field:"password"`.' }),

        t('TC-AUTH-0103', 'POST /api/auth/register password length boundaries 7 / 8 / 72 / 73', async () => {
            const tryPw = (pw, n) => req('/api/auth/register', { method: 'POST', ip: randIp(), body: { email: `qa-p7-${RUN}-bva${n}@example.test`, password: pw } });
            st(await tryPw('abcdef1', 7), 400, 'INVALID_PASSWORD');
            st(await tryPw(`${'a'.repeat(72)}1`, 73), 400, 'INVALID_PASSWORD');
            // 8 and 72 are valid lengths: accepted (rows created, removed at cleanup).
            st(await tryPw('abcdefg1', 8), 200);
            st(await tryPw(`${'a'.repeat(71)}1`, 72), 200);
            for (const n of [8, 72]) { const row = await poll(() => one('SELECT id, username FROM users WHERE email=?', [`qa-p7-${RUN}-bva${n}@example.test`])); if (row) fx._created.users.push({ ...row, email: `qa-p7-${RUN}-bva${n}@example.test` }); }
        }, { role: 'Anonymous', type: 'boundary', data: 'passwords of length 7, 8, 72, 73 (letters + one digit)', expected: '7 and 73 → HTTP 400 `INVALID_PASSWORD`; 8 and 72 → HTTP 200.' }),

        t('TC-AUTH-0017', 'POST /api/auth/register rejects an existing username', async () => {
            const before = (await one('SELECT COUNT(*) n FROM users')).n;
            const r = await req('/api/auth/register', { method: 'POST', ip: randIp(), body: { username: 'demo-learner', email: `qa-p7-${RUN}-dup@example.test`, password: QA_PW } });
            st(r, 409, 'USERNAME_TAKEN'); eq(r.data?.error?.field, 'username', 'field');
            eq((await one('SELECT COUNT(*) n FROM users')).n, before, 'user count');
        }, { role: 'Anonymous', type: 'error', expected: 'HTTP 409 `USERNAME_TAKEN`, `field:"username"`; the users table row count is unchanged.' }),

        t('TC-AUTH-0104', 'POST /api/auth/register with an already-registered e-mail answers exactly like a new sign-up (no enumeration)', async () => {
            const u = await fx.user('LEARNER', { prefix: 'enum' });
            const r = await req('/api/auth/register', { method: 'POST', ip: randIp(), body: { email: u.email, password: QA_PW } });
            st(r, 200); eq(JSON.stringify(r.data), JSON.stringify({ success: true, verificationRequired: true }), 'body');
            eq((await one('SELECT COUNT(*) n FROM users WHERE email=?', [u.email])).n, 1, 'still one account');
        }, { role: 'Anonymous', type: 'security', expected: 'HTTP 200 with the same body as a new sign-up; no second account is created.' }),

        t('TC-AUTH-0001', 'GET /api/auth/verify-email with a valid emailed token verifies the account', async () => {
            const { email, since, row } = await register();
            const token = await verifyToken(email, since);
            ok(token, 'token from Mailpit');
            const r = await req(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, { headers: { accept: 'application/json' }, ip: randIp() });
            st(r, 200); eq(r.data?.verified, true, 'verified');
            eq((await one('SELECT email_verified v FROM users WHERE id=?', [row.id])).v, 1, 'email_verified');
        }, { role: 'Anonymous', type: 'positive', data: 'token from the Mailpit verification mail; `Accept: application/json`', expected: 'HTTP 200 `{success:true, verified:true}`; users.email_verified becomes 1.' }),

        t('TC-AUTH-0105', 'GET /api/auth/verify-email with an already-used token is idempotent for a verified account', async () => {
            const { email, since, row } = await register();
            const token = await verifyToken(email, since);
            st(await req(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, { headers: { accept: 'application/json' }, ip: randIp() }), 200);
            const used = (await one('SELECT used_at u FROM email_verification_tokens WHERE user_id=? AND used_at IS NOT NULL', [row.id]))?.u;
            const again = await req(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, { headers: { accept: 'application/json' }, ip: randIp() });
            st(again, 200); eq(again.data?.verified, true, 'verified');
            eq((await one('SELECT used_at u FROM email_verification_tokens WHERE user_id=? AND used_at IS NOT NULL', [row.id]))?.u, used, 'used_at unchanged');
        }, { role: 'Anonymous', type: 'state transition', expected: 'Second click on the same link: HTTP 200 `verified:true` (double-click safe); the token used_at is not changed again.' }),

        t('TC-AUTH-0106', 'GET /api/auth/verify-email (browser) redirects to /verify-email?status=invalid for a bad token', async () => {
            const r = await req('/api/auth/verify-email?token=not-a-real-token', { ip: randIp() });
            st(r, 303);
            const loc = new URL(r.headers.get('location'));
            eq(loc.pathname, '/verify-email', 'path'); eq(loc.searchParams.get('status'), 'invalid', 'status');
        }, { role: 'Anonymous', type: 'error', expected: 'HTTP 303 to `/verify-email?status=invalid`.' }),

        t('TC-AUTH-0001R', 'GET /api/auth/verify-email rate-limits the 31st request from one IP in 10 minutes', async () => {
            const ip = randIp();
            const last = await flood(31, () => req('/api/auth/verify-email?token=x', { headers: { accept: 'application/json' }, ip }));
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After > 0');
        }, { role: 'Anonymous', type: 'boundary', data: '31 requests with one X-Forwarded-For address', expected: 'Requests 1–30 are answered normally; the 31st is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`.' }),

        t('TC-AUTH-0012', 'POST /api/auth/resend-verification mails a new link to an unverified account', async () => {
            const { email } = await register();
            const since = Date.now();
            const r = await req('/api/auth/resend-verification', { method: 'POST', ip: randIp(), body: { email } });
            st(r, 200); eq(r.data?.success, true, 'success');
            ok(await verifyToken(email, since), 'a new verification mail arrives');
        }, { role: 'Anonymous', type: 'positive', expected: 'HTTP 200 `{success:true}`; Mailpit receives a new verification link.' }),

        t('TC-AUTH-0107', 'POST /api/auth/resend-verification answers the same for an unknown e-mail', async () => {
            const r = await req('/api/auth/resend-verification', { method: 'POST', ip: randIp(), body: { email: `nobody-${RUN}@example.test` } });
            st(r, 200); eq(JSON.stringify(r.data), '{"success":true}', 'body');
        }, { role: 'Anonymous', type: 'security', expected: 'HTTP 200 `{success:true}` (no account enumeration).' }),

        t('TC-AUTH-0013', 'POST /api/auth/resend-verification rejects a non-string e-mail', async () => {
            const r = await req('/api/auth/resend-verification', { method: 'POST', ip: randIp(), body: { email: 5 } });
            st(r, 400, 'INVALID_EMAIL'); eq(r.data?.error?.field, 'email', 'field');
        }, { role: 'Anonymous', type: 'validation', data: '`{"email":5}`', expected: 'HTTP 400 `INVALID_EMAIL`, `field:"email"`.' }),

        t('TC-AUTH-0012R', 'POST /api/auth/resend-verification rate-limits the 6th request from one IP', async () => {
            const ip = randIp();
            const last = await flood(6, () => req('/api/auth/resend-verification', { method: 'POST', ip, body: { email: `nobody-${RUN}@example.test` } }));
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '6 requests, one IP (limit 5 per 10 minutes)', expected: 'The 6th request is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`.' }),

        t('TC-AUTH-0023', 'POST /api/auth/login with valid credentials returns the user and an HttpOnly session cookie', async () => {
            const r = await login('demo-learner');
            st(r, 200); eq(r.data?.success, true, 'success'); eq(r.data?.user?.username, 'demo-learner', 'username'); eq(r.data?.user?.role, 'learner', 'role');
            const sc = r.setCookie.find((c) => c.startsWith('lms_session='));
            ok(sc && /HttpOnly/i.test(sc) && /SameSite=Lax|SameSite=Strict/i.test(sc) && /Path=\//i.test(sc), `cookie flags: ${sc?.replace(/=[^;]+/, '=…')}`);
            ok(!('passwordHash' in (r.data.user || {})), 'no hash');
        }, { role: 'Anonymous', type: 'positive', data: 'demo-learner / seed password', expected: 'HTTP 200 `{success:true,user:{username,role:"learner"}}`; `lms_session` cookie is HttpOnly, SameSite, Path=/; no password hash in the body.' }),

        t('TC-AUTH-0024', 'POST /api/auth/login rejects an empty body', async () => {
            st(await req('/api/auth/login', { method: 'POST', ip: randIp(), body: {} }), 400, 'CREDENTIALS_REQUIRED');
        }, { role: 'Anonymous', type: 'validation', data: '`{}`', expected: 'HTTP 400 `CREDENTIALS_REQUIRED`.' }),

        t('TC-AUTH-0108', 'POST /api/auth/login rejects a wrong password with the generic message', async () => {
            const r = await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: 'demo-learner', password: QA_WRONG_PASSWORD } });
            st(r, 401, 'INVALID_CREDENTIALS'); ok(!cookieFrom(r.setCookie), 'no cookie');
            const r2 = await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: `nobody-${RUN}`, password: QA_WRONG_PASSWORD } });
            st(r2, 401, 'INVALID_CREDENTIALS'); eq(r2.data.error.message, r.data.error.message, 'same message for unknown user');
        }, { role: 'Anonymous', type: 'error', expected: 'HTTP 401 `INVALID_CREDENTIALS` with the same message for a wrong password and an unknown user; no cookie.' }),

        t('TC-AUTH-0109', 'POST /api/auth/login refuses an unverified account', async () => {
            const { row } = await register();
            const r = await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: row.username, password: QA_PW } });
            st(r, 403, 'EMAIL_NOT_VERIFIED'); ok(!cookieFrom(r.setCookie), 'no cookie');
        }, { role: 'Anonymous', type: 'state transition', expected: 'HTTP 403 `EMAIL_NOT_VERIFIED`; no session cookie.' }),

        t('TC-AUTH-0110', 'POST /api/auth/login names a closed account only to the holder of its password', async () => {
            const r = await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: 'demo-closed', password: DEMO_PASSWORD } });
            st(r, 403, 'ACCOUNT_CLOSED');
            st(await req('/api/auth/login', { method: 'POST', ip: randIp(), body: { username: 'demo-closed', password: QA_WRONG_PASSWORD } }), 401, 'INVALID_CREDENTIALS');
        }, { role: 'Anonymous', type: 'security', data: 'seeded demo-closed (read only)', expected: 'Right password → HTTP 403 `ACCOUNT_CLOSED`; wrong password → HTTP 401 `INVALID_CREDENTIALS`.' }),

        t('TC-AUTH-0023R', 'POST /api/auth/login: the 11th wrong attempt for one IP+username is rate-limited', async () => {
            const ip = randIp();
            const last = await flood(11, () => req('/api/auth/login', { method: 'POST', ip, body: { username: `nobody-${RUN}`, password: QA_WRONG_PASSWORD } }));
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '11 attempts, one IP, one username (limit 10 per 10 minutes)', expected: 'The 11th attempt is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`.' }),

        t('TC-AUTH-0111', 'Proxy limits /api/auth/login to 30 requests per IP per 10 minutes', async () => {
            const ip = randIp();
            const last = await flood(31, (i) => req('/api/auth/login', { method: 'POST', ip, body: { username: `nobody-${RUN}-${i}`, password: 'x' } }));
            st(last, 429); eq(last.data?.error, 'Too many requests', 'legacy body'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '31 requests from one IP with distinct usernames', expected: 'The 31st request is HTTP 429 `{ "error": "Too many requests" }` from the proxy with a positive `Retry-After`.' }),

        t('TC-AUTH-0002', 'POST /api/auth/touch refreshes a valid session cookie', async () => {
            const u = await fx.learner('touch');
            const r = await req('/api/auth/touch', { method: 'POST', cookie: u.cookie });
            st(r, 200); eq(r.data?.success, true, 'success'); ok(cookieFrom(r.setCookie), 'refreshed lms_session cookie');
            st(await req('/api/auth/me', { cookie: cookieFrom(r.setCookie) }), 200);
        }, { role: 'Learner', type: 'positive', data: 'fresh qa-p7 learner session', expected: 'HTTP 200 `{success:true}` with a new `lms_session` cookie that works on `/api/auth/me`.' }),

        t('TC-AUTH-0112', 'POST /api/auth/touch without a session answers 401', async () => {
            st(await req('/api/auth/touch', { method: 'POST' }), 401, 'legacy:Unauthorized');
        }, { role: 'Anonymous', type: 'permission', expected: 'HTTP 401 `{ "error": "Unauthorized" }`; no cookie is issued.' }),

        t('TC-AUTH-0020', 'POST /api/auth/logout clears the session cookie and sets the logout marker', async () => {
            const u = await fx.learner('lo');
            const r = await req('/api/auth/logout', { method: 'POST', cookie: u.cookie });
            st(r, 200); eq(r.data?.success, true, 'success');
            const sc = r.setCookie.join('\n');
            ok(/lms_session=;/.test(sc) && /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(sc), 'session cookie cleared');
            ok(/=1;/.test(sc), 'logout marker set');
        }, { role: 'Learner', type: 'positive', expected: 'HTTP 200 `{success:true}`; `lms_session` is cleared (Max-Age=0) and the logout marker cookie is set to 1.' }),

        t('TC-AUTH-0019', 'GET /api/auth/logout behaves like POST (clears the cookie)', async () => {
            const r = await req('/api/auth/logout');
            st(r, 200); eq(r.data?.success, true, 'success'); ok(/lms_session=;/.test(r.setCookie.join('\n')), 'cookie cleared');
            ok(/no-store/.test(r.headers.get('cache-control') || ''), 'no-store');
        }, { role: 'Anonymous', type: 'positive', expected: 'HTTP 200 `{success:true}`, `Cache-Control: no-store`, `lms_session` cleared.' }),

        t('TC-AUTH-0113', 'A session token replayed after logout is rejected (server-side invalidation)', async () => {
            const u = await fx.learner('replay');
            st(await req('/api/auth/logout', { method: 'POST', cookie: u.cookie }), 200);
            const r = await req('/api/auth/me', { cookie: u.cookie });
            st(r, 401);
        }, { role: 'Learner', type: 'security', bug: 'P7-BUG-001', expected: 'After logout, replaying the old `lms_session` value on `/api/auth/me` is HTTP 401 (OWASP ASVS 3.3.1).' }),

        t('TC-AUTH-0028', 'POST /api/auth/forgot-password mails a reset link to an existing account', async () => {
            const u = await fx.user('LEARNER', { prefix: 'fp' });
            const since = Date.now();
            const r = await req('/api/auth/forgot-password', { method: 'POST', ip: randIp(), body: { email: u.email } });
            st(r, 200); eq(r.data?.success, true, 'success');
            ok(await resetToken(u.email, since), 'reset mail with token');
            const r2 = await req('/api/auth/forgot-password', { method: 'POST', ip: randIp(), body: { email: `nobody-${RUN}@example.test` } });
            st(r2, 200); eq(JSON.stringify(r2.data), JSON.stringify(r.data), 'same body for unknown e-mail');
        }, { role: 'Anonymous', type: 'positive', expected: 'HTTP 200 generic body; Mailpit receives a reset link; an unknown e-mail gets the identical body.' }),

        t('TC-AUTH-0029', 'POST /api/auth/forgot-password rejects a missing e-mail', async () => {
            st(await req('/api/auth/forgot-password', { method: 'POST', ip: randIp(), body: {} }), 400, 'INVALID_EMAIL');
        }, { role: 'Anonymous', type: 'validation', data: '`{}`', expected: 'HTTP 400 `INVALID_EMAIL`.' }),

        t('TC-AUTH-0028R', 'POST /api/auth/forgot-password rate-limits the 6th request for one IP+e-mail', async () => {
            const ip = randIp(); const email = `nobody-${RUN}-rl@example.test`;
            const last = await flood(6, () => req('/api/auth/forgot-password', { method: 'POST', ip, body: { email } }));
            st(last, 429, 'RATE_LIMITED'); ok(Number(last.headers.get('retry-after')) > 0, 'Retry-After');
        }, { role: 'Anonymous', type: 'boundary', data: '6 requests, one IP, one e-mail (limit 5 per 15 minutes)', expected: 'The 6th request is HTTP 429 `RATE_LIMITED` with a positive `Retry-After`.' }),

        t('TC-AUTH-0009', 'POST /api/auth/reset-password with the mailed token sets the new password and ends old sessions', async () => {
            const u = await fx.learner('rp');
            const since = Date.now();
            st(await req('/api/auth/forgot-password', { method: 'POST', ip: randIp(), body: { email: u.email } }), 200);
            const token = await resetToken(u.email, since);
            ok(token, 'reset token');
            const newPw = QA_CHANGED_PASSWORD;
            const r = await req('/api/auth/reset-password', { method: 'POST', ip: randIp(), body: { token, password: newPw, confirmPassword: newPw } });
            st(r, 200); eq(r.data?.success, true, 'success');
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
            st(await login(u.username, QA_PW), 401, 'INVALID_CREDENTIALS');
            st(await login(u.username, newPw), 200);
            st(await req('/api/auth/reset-password', { method: 'POST', ip: randIp(), body: { token, password: newPw } }), 400, 'INVALID_RESET_TOKEN');
            u.password = newPw;
        }, { role: 'Anonymous', type: 'positive', expected: 'HTTP 200; the old session cookie gets 401; the old password fails and the new one logs in; the token cannot be reused (400 `INVALID_RESET_TOKEN`).' }),

        t('TC-AUTH-0010', 'POST /api/auth/reset-password rejects a missing token', async () => {
            const r = await req('/api/auth/reset-password', { method: 'POST', ip: randIp(), body: { password: QA_PW } });
            st(r, 400, 'INVALID_RESET_TOKEN'); eq(r.data?.error?.field, 'token', 'field');
        }, { role: 'Anonymous', type: 'validation', data: '`{"password":"…"}`', expected: 'HTTP 400 `INVALID_RESET_TOKEN`, `field:"token"`; no user changes.' }),

        t('TC-AUTH-0114', 'POST /api/auth/reset-password rejects mismatched confirmation', async () => {
            const r = await req('/api/auth/reset-password', { method: 'POST', ip: randIp(), body: { token: 'x'.repeat(40), password: QA_PW, confirmPassword: `${QA_PW}x` } });
            st(r, 400, 'PASSWORD_MISMATCH');
        }, { role: 'Anonymous', type: 'validation', expected: 'HTTP 400 `PASSWORD_MISMATCH`, `field:"confirmPassword"`.' }),

        t('TC-AUTH-0026', 'GET /api/auth/google/start without Google credentials redirects to /login?error=google_not_configured', async () => {
            const r = await req('/api/auth/google/start');
            st(r, [302, 303, 307]);
            const loc = new URL(r.headers.get('location'));
            if (envValue('GOOGLE_CLIENT_ID')) { eq(loc.hostname, 'accounts.google.com', 'authorize host'); ok(r.setCookie.length > 0, 'state cookie'); }
            else { eq(loc.pathname, '/login', 'path'); eq(loc.searchParams.get('error'), 'google_not_configured', 'error'); }
        }, { role: 'Anonymous', type: 'positive', data: 'local env without GOOGLE_CLIENT_ID', expected: 'Redirect to `/login?error=google_not_configured` (with credentials configured: redirect to accounts.google.com plus a signed state cookie).' }),

        t('TC-AUTH-0027', 'GET /api/auth/google/callback without code/state redirects to /login?error=google_missing_code', async () => {
            const r = await req('/api/auth/google/callback');
            st(r, [302, 303, 307]); eq(new URL(r.headers.get('location')).searchParams.get('error'), 'google_missing_code', 'error');
        }, { role: 'Anonymous', type: 'error', expected: 'Redirect to `/login?error=google_missing_code`; no session cookie.' }),

        t('TC-AUTH-0115', 'GET /api/auth/google/callback with a forged state redirects to google_invalid_state', async () => {
            const r = await req('/api/auth/google/callback?code=abc&state=forged');
            st(r, [302, 303, 307]); eq(new URL(r.headers.get('location')).searchParams.get('error'), 'google_invalid_state', 'error');
            ok(!cookieFrom(r.setCookie), 'no session cookie');
        }, { role: 'Anonymous', type: 'security', expected: 'Redirect to `/login?error=google_invalid_state`; no session cookie (CSRF state check).' }),

        t('TC-AUTH-0116', 'A must-change-password session is limited to the password change API', async () => {
            const u = await fx.user('LEARNER', { prefix: 'mcp', extra: { mustChangePassword: true } });
            const l = await login(u.username, u.password);
            st(l, 200);
            const r = await req('/api/my-learning-summary', { cookie: l.cookie });
            st(r, 403, 'MUST_CHANGE_PASSWORD');
            st(await req('/api/auth/touch', { method: 'POST', cookie: l.cookie }), 200);
        }, { role: 'Learner', type: 'state transition', data: 'qa user created by admin with mustChangePassword:true', expected: 'Other APIs answer HTTP 403 `MUST_CHANGE_PASSWORD`; `/api/auth/touch` stays allowed.' }),

        pageRenders('TC-AUTH-0031', '/auth/callback', 'anonymous'),
        pageRenders('TC-AUTH-0117', '/login', 'anonymous', { title: 'Page /login renders for Anonymous' }),
        pageRenders('TC-AUTH-0118', '/register', 'anonymous', { title: 'Page /register renders for Anonymous' }),
        pageRenders('TC-AUTH-0119', '/forgot-password', 'anonymous', { title: 'Page /forgot-password renders for Anonymous' }),
    ],
};
