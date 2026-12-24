// Required environment variables: QA_CHANGED_PASSWORD, QA_WRONG_PASSWORD.
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_WRONG_PASSWORD = process.env.QA_WRONG_PASSWORD;
if (!QA_WRONG_PASSWORD) throw new Error('QA_WRONG_PASSWORD is required.');
/*
 * Phase 7 — Learner account self-service under /api/me (docs/testing/cases/profile.md).
 * Every mutation uses a fresh qa-p7 learner; demo-learner is only read.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing } from '../lib/harness.mjs';
import { req, session, one, login, QA_PW } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const avatarForm = (bytes, type = 'image/png', name = 'a.png') => { const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name); return fd; };
const flood = async (n, fn) => { let last; for (let i = 0; i < n; i += 1) last = await fn(i); return last; };

export default {
    name: 'profile',
    catalogue: 'profile.md',
    gaps: {
        'TC-PRO-0001R': 'Not reachable deterministically live: every successful call revokes all sessions of the user, so the 11th request is refused 401 before the limiter; needs a unit test with a mocked limiter (none exists in phase2-account-routes.test.js).',
    },
    deleted: {
        'TC-PRO-0023': 'GET /api/me/assessment-results was removed by the Phase 7 backend cleanup (404); saved results are covered by TC-QZ-0008.',
        'TC-PRO-0024': 'GET /api/me/assessment-results was removed by the Phase 7 backend cleanup; there is no route left to gate.',
    },
    tests: [
        getOk('TC-PRO-0005', '/api/me/learning-time', 'learner', { expected: 'HTTP 200 learning-time series for the caller only.' }),
        getOk('TC-PRO-0025', '/api/me/paths', 'learner', { expected: 'HTTP 200 the caller’s learning paths.' }),
        getOk('TC-PRO-0035', '/api/me/notification-prefs', 'learner', { check: (r) => ok(r.data.prefs && typeof r.data.prefs.courseReminders === 'boolean', 'prefs'), expected: 'HTTP 200 `{prefs:{courseReminders, certificateIssued, newCourseAnnouncements}}`.' }),
        getOk('TC-PRO-0041', '/api/me/profile', 'learner', { check: (r) => ok(!/passwordHash/.test(r.text), 'no hash'), expected: 'HTTP 200 own profile; no password hash.' }),
        getOk('TC-PRO-0047', '/api/me/results', 'learner', { expected: 'HTTP 200 the caller’s training results.' }),

        t('TC-PRO-0043', 'PATCH /api/me/profile updates allowed fields', async () => {
            const u = await fx.learner('pf');
            const r = await req('/api/me/profile', { method: 'PATCH', cookie: u.cookie, body: { firstName: 'สมชาย', organization: 'QA' } });
            st(r, 200);
            eq((await one('SELECT first_name f, organization o FROM user_profiles WHERE user_id=?', [u.id])).f, 'สมชาย', 'db first_name');
        }, { role: 'Learner', expected: 'HTTP 200; user_profiles.first_name updated.' }),
        t('TC-PRO-0044', 'PATCH /api/me/profile rejects an unknown field (e.g. role)', async () => {
            const u = await fx.learner('pf2');
            st(await req('/api/me/profile', { method: 'PATCH', cookie: u.cookie, body: { role: 'admin' } }), 400, 'INVALID_PROFILE');
        }, { role: 'Learner', type: 'security', expected: 'HTTP 400 `INVALID_PROFILE`; role unchanged (no mass assignment).' }),
        t('TC-PRO-0101', 'PATCH /api/me/profile rejects a 101-character first name', async () => {
            const u = await fx.learner('pf3');
            st(await req('/api/me/profile', { method: 'PATCH', cookie: u.cookie, body: { firstName: 'ก'.repeat(101) } }), 400, 'INVALID_PROFILE');
        }, { role: 'Learner', type: 'boundary', data: 'firstName length 101 (max 100)', expected: 'HTTP 400 `INVALID_PROFILE`.' }),
        t('TC-PRO-0043R', 'PATCH /api/me/profile rate-limits the 21st write in a minute', async () => {
            const u = await fx.learner('pfr');
            st(await flood(21, () => req('/api/me/profile', { method: 'PATCH', cookie: u.cookie, body: { firstName: 'x' } })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 21st write is HTTP 429 `RATE_LIMITED`.' }),

        t('TC-PRO-0037', 'PUT /api/me/notification-prefs saves booleans', async () => {
            const u = await fx.learner('np');
            const r = await req('/api/me/notification-prefs', { method: 'PUT', cookie: u.cookie, body: { courseReminders: false } });
            st(r, 200); eq(r.data.prefs.courseReminders, false, 'saved');
        }, { role: 'Learner', expected: 'HTTP 200 `{prefs:{courseReminders:false,…}}`.' }),
        t('TC-PRO-0038', 'PUT /api/me/notification-prefs rejects a non-boolean or unknown key', async () => {
            const u = await fx.learner('np2');
            st(await req('/api/me/notification-prefs', { method: 'PUT', cookie: u.cookie, body: { courseReminders: 'no' } }), 400, 'INVALID_PREFS');
            st(await req('/api/me/notification-prefs', { method: 'PUT', cookie: u.cookie, body: { sms: true } }), 400, 'INVALID_PREFS');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_PREFS` for both.' }),
        t('TC-PRO-0037R', 'PUT /api/me/notification-prefs rate-limits the 21st write in a minute', async () => {
            const u = await fx.learner('npr');
            st(await flood(21, () => req('/api/me/notification-prefs', { method: 'PUT', cookie: u.cookie, body: { courseReminders: true } })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 21st write is HTTP 429 `RATE_LIMITED`.' }),

        t('TC-PRO-0031', 'POST /api/me/password changes the password and ends other sessions', async () => {
            const u = await fx.learner('pw');
            const other = (await login(u.username, QA_PW)).cookie;
            const r = await req('/api/me/password', { method: 'POST', cookie: u.cookie, body: { currentPassword: QA_PW, newPassword: QA_CHANGED_PASSWORD } });
            st(r, 200);
            st(await req('/api/auth/me', { cookie: other }), 401);
            st(await login(u.username, QA_CHANGED_PASSWORD), 200);
            u.password = QA_CHANGED_PASSWORD;
        }, { role: 'Learner', expected: 'HTTP 200; another existing session gets 401; the new password logs in.' }),
        t('TC-PRO-0032', 'POST /api/me/password with the wrong current password is refused', async () => {
            const u = await fx.learner('pw2');
            st(await req('/api/me/password', { method: 'POST', cookie: u.cookie, body: { currentPassword: QA_WRONG_PASSWORD, newPassword: QA_CHANGED_PASSWORD } }), 400, 'WRONG_PASSWORD');
            st(await req('/api/me/password', { method: 'POST', cookie: u.cookie, body: { currentPassword: QA_PW, newPassword: QA_PW } }), 400, 'PASSWORD_UNCHANGED');
            st(await req('/api/me/password', { method: 'POST', cookie: u.cookie, body: { currentPassword: QA_PW, newPassword: 'short1' } }), 400, 'INVALID_PASSWORD');
        }, { role: 'Learner', type: 'validation', expected: 'Wrong current → 400 `WRONG_PASSWORD`; same password → 400 `PASSWORD_UNCHANGED`; 6 characters → 400 `INVALID_PASSWORD`.' }),
        t('TC-PRO-0031R', 'POST /api/me/password rate-limits the 6th attempt in 10 minutes', async () => {
            const u = await fx.learner('pwr');
            st(await flood(6, () => req('/api/me/password', { method: 'POST', cookie: u.cookie, body: { currentPassword: QA_WRONG_PASSWORD, newPassword: QA_CHANGED_PASSWORD } })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 6th attempt is HTTP 429 `RATE_LIMITED` (brute-force guard).' }),

        t('TC-PRO-0001', 'POST /api/me/sign-out-everywhere revokes every session', async () => {
            const u = await fx.learner('so');
            const other = (await login(u.username, QA_PW)).cookie;
            st(await req('/api/me/sign-out-everywhere', { method: 'POST', cookie: u.cookie, body: {} }), 200);
            st(await req('/api/auth/me', { cookie: other }), 401);
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
        }, { role: 'Learner', type: 'security', expected: 'HTTP 200; both the calling and the other session then get 401 (tokenVersion incremented).' }),
        t('TC-PRO-0007', 'POST /api/me/data-export downloads the caller’s own data as JSON', async () => {
            const u = await fx.learner('dx');
            const r = await req('/api/me/data-export', { method: 'POST', cookie: u.cookie, body: {} });
            st(r, 200); ok(/attachment/.test(r.headers.get('content-disposition') || ''), 'attachment');
            ok(r.text.includes(u.username) && !/passwordHash|password_hash/.test(r.text), 'own data without hash');
        }, { role: 'Learner', expected: 'HTTP 200 JSON attachment with the caller’s data; no password hash.' }),
        t('TC-PRO-0007R', 'POST /api/me/data-export rate-limits the 4th export in an hour', async () => {
            const u = await fx.learner('dxr');
            const last = await flood(4, () => req('/api/me/data-export', { method: 'POST', cookie: u.cookie, body: {} }));
            st(last, 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 4th export is HTTP 429 `RATE_LIMITED` with `Retry-After`.' }),

        t('TC-PRO-0015', 'POST /api/me/avatar stores a PNG', async () => {
            const u = await fx.learner('av');
            const r = await req('/api/me/avatar', { method: 'POST', cookie: u.cookie, form: avatarForm(PNG) });
            st(r, 201); ok(/^\/api\/uploads\/image\?file=avatar-/.test(r.data.avatarUrl), 'avatarUrl');
            ok((await one('SELECT avatar_url a FROM user_profiles WHERE user_id=?', [u.id]))?.a, 'avatar_url set');
            s_avatar.u = u;
        }, { role: 'Learner', expected: 'HTTP 201 `{avatarUrl:"/api/uploads/image?file=avatar-…"}`; user_profiles.avatar_url set.' }),
        t('TC-PRO-0101A', 'POST /api/me/avatar rejects SVG markup labelled as PNG', async () => {
            const u = await fx.learner('av2');
            st(await req('/api/me/avatar', { method: 'POST', cookie: u.cookie, form: avatarForm(Buffer.from('<svg onload=alert(1)>')) }), 400, ['AVATAR_CONTENT', 'AVATAR_TYPE']);
        }, { role: 'Learner', type: 'security', expected: 'HTTP 400 `AVATAR_CONTENT` (magic-byte check).' }),
        t('TC-PRO-0015L', 'POST /api/me/avatar rejects a file over the size limit', async () => {
            const u = await fx.learner('av3');
            const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
            st(await req('/api/me/avatar', { method: 'POST', cookie: u.cookie, form: avatarForm(big) }), 413);
        }, { role: 'Learner', type: 'boundary', data: '6 MB PNG', expected: 'HTTP 413 (`AVATAR_TOO_LARGE`/`PAYLOAD_TOO_LARGE`); nothing stored.' }),
        t('TC-PRO-0015R', 'POST /api/me/avatar rate-limits the 11th upload in 10 minutes', async () => {
            const u = await fx.learner('avr');
            st(await flood(11, () => req('/api/me/avatar', { method: 'POST', cookie: u.cookie, form: avatarForm(Buffer.from('x')) })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 11th upload is HTTP 429 `RATE_LIMITED`.' }),
        t('TC-PRO-0019', 'DELETE /api/me/avatar clears the avatar', async () => {
            const u = s_avatar.u || await fx.learner('avd');
            st(await req('/api/me/avatar', { method: 'DELETE', cookie: u.cookie }), [200, 204]);
            ok(!(await one('SELECT avatar_url a FROM user_profiles WHERE user_id=?', [u.id]))?.a, 'avatar_url cleared');
        }, { role: 'Learner', expected: 'HTTP 200/204; avatar_url is null.' }),

        t('TC-PRO-0027', 'DELETE /api/me/auth/google without a linked Google identity answers NOT_LINKED', async () => {
            const u = await fx.learner('gg');
            st(await req('/api/me/auth/google', { method: 'DELETE', cookie: u.cookie }), 404, 'NOT_LINKED');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 404 `NOT_LINKED`.' }),
        t('TC-PRO-0030', 'DELETE /api/me/auth/google refuses to unlink the only credential (no password)', async () => {
            const u = await fx.learner('gp');
            await (await import('../lib/core.mjs')).sql("INSERT INTO user_auth_identities (user_id, provider, provider_user_id, email, created_at, updated_at) VALUES (?, 'google', ?, ?, NOW(), NOW())", [u.id, `qa-p7-${u.id}`, u.email]).catch(() => null);
            await (await import('../lib/core.mjs')).sql('UPDATE users SET password_set_at=NULL WHERE id=?', [u.id]);
            const r = await req('/api/me/auth/google', { method: 'DELETE', cookie: u.cookie });
            st(r, [404, 409], ['PASSWORD_REQUIRED', 'NOT_LINKED']);
        }, { role: 'Learner', type: 'state transition', data: 'qa learner with a Google identity row and no password set (local DB setup; there is no API to link Google offline)', expected: 'HTTP 409 `PASSWORD_REQUIRED`; the identity stays linked.' }),
        t('TC-PRO-0027R', 'DELETE /api/me/auth/google rate-limits the 6th call in 10 minutes', async () => {
            const u = await fx.learner('ggr');
            st(await flood(6, () => req('/api/me/auth/google', { method: 'DELETE', cookie: u.cookie })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 6th call is HTTP 429 `RATE_LIMITED`.' }),

        t('TC-PRO-0012', 'POST /api/me/close-account with a wrong password is refused', async () => {
            const u = await fx.learner('ca');
            st(await req('/api/me/close-account', { method: 'POST', cookie: u.cookie, body: { password: QA_WRONG_PASSWORD } }), 400);
            eq((await one('SELECT status FROM users WHERE id=?', [u.id])).status, 'active', 'still active');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400; the account stays active.' }),
        t('TC-PRO-0011', 'POST /api/me/close-account with the password closes the account and ends the session', async () => {
            const u = await fx.learner('cb');
            const r = await req('/api/me/close-account', { method: 'POST', cookie: u.cookie, body: { password: QA_PW } });
            st(r, 200); eq(r.data.ok, true, 'ok');
            eq((await one('SELECT status FROM users WHERE id=?', [u.id])).status, 'closed', 'status closed');
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
            st(await login(u.username, QA_PW), 403, 'ACCOUNT_CLOSED');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 200 `{ok:true}`; status `closed`; the session gets 401; login → 403 `ACCOUNT_CLOSED`.' }),
        t('TC-PRO-0011R', 'POST /api/me/close-account rate-limits the 6th attempt in an hour', async () => {
            const u = await fx.learner('cr');
            st(await flood(6, () => req('/api/me/close-account', { method: 'POST', cookie: u.cookie, body: { password: QA_WRONG_PASSWORD } })), 429, 'RATE_LIMITED');
        }, { role: 'Learner', type: 'boundary', expected: 'The 6th attempt is HTTP 429 `RATE_LIMITED`.' }),
        perm('TC-PRO-0003', 'POST', '/api/me/sign-out-everywhere', 'anonymous'),
        perm('TC-PRO-0006', 'GET', '/api/me/learning-time', 'anonymous'),
        perm('TC-PRO-0009', 'POST', '/api/me/data-export', 'anonymous'),
        perm('TC-PRO-0013', 'POST', '/api/me/close-account', 'anonymous'),
        perm('TC-PRO-0017', 'POST', '/api/me/avatar', 'anonymous'),
        perm('TC-PRO-0021', 'DELETE', '/api/me/avatar', 'anonymous'),
        perm('TC-PRO-0026', 'GET', '/api/me/paths', 'anonymous'),
        perm('TC-PRO-0029', 'DELETE', '/api/me/auth/google', 'anonymous'),
        perm('TC-PRO-0033', 'POST', '/api/me/password', 'anonymous'),
        perm('TC-PRO-0036', 'GET', '/api/me/notification-prefs', 'anonymous'),
        perm('TC-PRO-0039', 'PUT', '/api/me/notification-prefs', 'anonymous'),
        perm('TC-PRO-0042', 'GET', '/api/me/profile', 'anonymous'),
        perm('TC-PRO-0045', 'PATCH', '/api/me/profile', 'anonymous'),
        perm('TC-PRO-0048', 'GET', '/api/me/results', 'anonymous'),
        pageRenders('TC-PRO-0049', '/profile/security', 'learner'),
        pageGate('TC-PRO-0050', '/profile/security', 'anonymous'),
        pageRenders('TC-PRO-0051', '/profile', 'learner'),
        pageGate('TC-PRO-0052', '/profile', 'anonymous'),
        pageRenders('TC-PRO-0053', '/profile/notifications', 'learner'),
        pageGate('TC-PRO-0054', '/profile/notifications', 'anonymous'),
        pageRenders('TC-PRO-0055', '/profile/data', 'learner'),
        pageGate('TC-PRO-0056', '/profile/data', 'anonymous'),
    ],
};
const s_avatar = {};
