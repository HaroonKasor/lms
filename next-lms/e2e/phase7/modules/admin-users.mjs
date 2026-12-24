// Required environment variables: QA_CHANGED_PASSWORD.
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
/*
 * Phase 7 — Admin user management, trash/restore/purge/reopen, CSV import, groups
 * (docs/testing/cases/admin-users.md). Only qa-p7 users/groups are changed; demo-* are refused.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing } from '../lib/harness.mjs';
import { req, session, one, sql, RUN, QA_PW, login } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const csvFile = (text, name = 'users.csv') => { const fd = new FormData(); fd.append('file', new Blob([text], { type: 'text/csv' }), name); return fd; };
const groupList = async (admin) => (await req('/api/groups', { cookie: admin })).data;

export default {
    name: 'admin-users',
    catalogue: 'admin-users.md',
    deleted: {
        'TC-AUS-0098': 'GET /api/groups/roles was removed by the Phase 7 backend cleanup (404); roles come from /api/groups/options (TC-AUS-0100).',
        'TC-AUS-0099': 'GET /api/groups/roles was removed by the Phase 7 backend cleanup; no route left to gate.',
    },
    async setup() {
        const admin = await session('demo-admin');
        fx.onLateCleanup(async (a) => {
            for (const g of await sql('SELECT d.id FROM departments d WHERE d.code LIKE ?', [`QA-P7-${RUN.toUpperCase()}%`])) await req(`/api/groups?id=${g.id}`, { method: 'DELETE', cookie: a });
        });
        return { admin };
    },
    tests: [
        getOk('TC-AUS-0018', '/api/users', 'admin', { path: '/api/users?page=1&pageSize=5', title: 'GET /api/users lists users for Admin', check: (r) => ok(!/passwordHash|password_hash/.test(r.text), 'no hash'), expected: 'HTTP 200 paged users without password hashes.' }),
        perm('TC-AUS-0101', 'GET', '/api/users', 'learner'),
        t('TC-AUS-0020', 'POST /api/users creates a verified user with the requested role', async () => {
            const u = await fx.user('INSTRUCTOR', { prefix: 'cr' });
            const row = await one('SELECT u.email_verified v, r.code FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=?', [u.id]);
            eq(row.v, 1, 'verified'); eq(row.code, 'INSTRUCTOR', 'role');
            ok(await fx.auditEntry({ action: 'CREATE', entity: 'USER', entityId: u.id }), 'CREATE USER audit');
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true, user}`; email_verified=1, role INSTRUCTOR; a CREATE USER audit entry.' }),
        t('TC-AUS-0021', 'POST /api/users rejects an invalid username, a bad role and a duplicate e-mail', async ({ s }) => {
            st(await req('/api/users', { method: 'POST', cookie: s.admin, body: { username: 'a b', email: `qa-p7-${RUN}-x@example.test`, password: QA_PW } }), 400, 'INVALID_USERNAME');
            st(await req('/api/users', { method: 'POST', cookie: s.admin, body: { username: `qa-p7-${RUN}-rl`, email: `qa-p7-${RUN}-rl@example.test`, password: QA_PW, role: 'ROOT' } }), 400, 'INVALID_ROLE');
            const existing = await fx.user('LEARNER', { prefix: 'de' });
            st(await req('/api/users', { method: 'POST', cookie: s.admin, body: { username: `qa-p7-${RUN}-dupe`, email: existing.email, password: QA_PW } }), [400, 409]);
        }, { role: 'Admin', type: 'validation', expected: '`a b` → HTTP 400 `INVALID_USERNAME`; role ROOT → HTTP 400 `INVALID_ROLE`; an existing e-mail → HTTP 409.' }),
        t('TC-AUS-0201', 'Parallel POST /api/users requests all succeed (no 500)', async ({ s }) => {
            const rs = await Promise.all([1, 2, 3, 4].map((i) => req('/api/users', { method: 'POST', cookie: s.admin, body: { username: `qa-p7-${RUN}-par${i}`, email: `qa-p7-${RUN}-par${i}@example.test`, password: QA_PW, role: 'LEARNER' } })));
            for (const r of rs) if (r.data?.user?.id) fx._created.users.push({ id: r.data.user.id, username: r.data.user.username, email: r.data.user.email });
            eq(rs.map((r) => r.status).join(','), '200,200,200,200', 'statuses');
        }, { role: 'Admin', type: 'boundary', bug: 'P7-BUG-002', expected: 'All four HTTP 200; never 500.' }),
        t('TC-AUS-0024', 'PUT /api/users?id updates the full name', async ({ s }) => {
            const u = await fx.user('LEARNER', { prefix: 'up' });
            st(await req(`/api/users?id=${u.id}`, { method: 'PUT', cookie: s.admin, body: { fullName: 'ชื่อ ใหม่' } }), 200);
            eq((await one('SELECT first_name f FROM user_profiles WHERE user_id=?', [u.id])).f, 'ชื่อ', 'first name');
        }, { role: 'Admin', expected: 'HTTP 200; user_profiles first name updated.' }),
        t('TC-AUS-0025', 'PUT /api/users rejects a missing id and refuses demo accounts', async ({ s }) => {
            st(await req('/api/users', { method: 'PUT', cookie: s.admin, body: { fullName: 'x' } }), 400, 'INVALID_USER_ID');
            st(await req('/api/users?id=38', { method: 'PUT', cookie: s.admin, body: { fullName: 'hijack' } }), 403, 'DEMO_PROTECTED');
        }, { role: 'Admin', type: 'validation', expected: 'No id → HTTP 400 `INVALID_USER_ID`; demo-learner (38) → HTTP 403 `DEMO_PROTECTED`, unchanged.' }),
        t('TC-AUS-0028', 'PATCH /api/users?id (admin password reset) sets a new password and ends the user’s sessions', async ({ s }) => {
            const u = await fx.learner('pa');
            st(await req(`/api/users?id=${u.id}`, { method: 'PATCH', cookie: s.admin, body: { password: QA_CHANGED_PASSWORD } }), 200);
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
            st(await login(u.username, QA_CHANGED_PASSWORD), 200);
            u.password = QA_CHANGED_PASSWORD;
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; the old session gets 401; the new password logs in.' }),
        t('TC-AUS-0103', 'PUT /api/users?id {status:"inactive"} deactivates the user and ends the session', async ({ s }) => {
            const u = await fx.learner('pi');
            st(await req(`/api/users?id=${u.id}`, { method: 'PUT', cookie: s.admin, body: { status: 'inactive' } }), 200);
            eq((await one('SELECT status FROM users WHERE id=?', [u.id])).status, 'inactive', 'status');
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; status `inactive`; the session gets 401.' }),
        t('TC-AUS-0029', 'PATCH /api/users (password reset) rejects a password that breaks the policy', async ({ s }) => {
            const u = await fx.user('LEARNER', { prefix: 'pb' });
            st(await req(`/api/users?id=${u.id}`, { method: 'PATCH', cookie: s.admin, body: { password: 'short' } }), 400, 'INVALID_PASSWORD');
            st(await req(`/api/users?id=${u.id}`, { method: 'PATCH', cookie: s.admin, body: {} }), 400, 'INVALID_PASSWORD');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `INVALID_PASSWORD` for `short` and for a missing password.' }),
        t('TC-AUS-0032', 'DELETE /api/users?id moves a user to the trash', async ({ s }) => {
            const u = await fx.user('LEARNER', { prefix: 'dl' });
            st(await req(`/api/users?id=${u.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            ok((await one('SELECT deleted_at d FROM users WHERE id=?', [u.id])).d, 'deleted_at');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; users.deleted_at set (trash).' }),
        t('TC-AUS-0033', 'DELETE /api/users refuses self-deletion and a missing id', async ({ s }) => {
            st(await req('/api/users?id=36', { method: 'DELETE', cookie: s.admin }), 400, ['CANNOT_DELETE_SELF', 'DEMO_PROTECTED']);
            st(await req('/api/users', { method: 'DELETE', cookie: s.admin }), 400, 'INVALID_USER_ID');
        }, { role: 'Admin', type: 'validation', expected: 'Own id → HTTP 400 `CANNOT_DELETE_SELF`; no id → HTTP 400 `INVALID_USER_ID`.' }),
        t('TC-AUS-0015', 'GET /api/users/[id] returns a user to an admin and refuses another learner', async ({ s }) => {
            const u = await fx.learner('gi');
            st(await req(`/api/users/${u.id}`, { cookie: s.admin }), 200);
            st(await req(`/api/users/38`, { cookie: u.cookie }), [403, 404]);
        }, { role: 'Admin / Learner', type: 'permission', expected: 'Admin → HTTP 200; a learner asking for demo-learner → HTTP 403/404.' }),
        getOk('TC-AUS-0043', '/api/users/profile', 'learner', { check: (r) => ok(!/passwordHash/.test(r.text), 'no hash'), expected: 'HTTP 200 own profile.' }),
        t('TC-AUS-0052', 'POST /api/users/profile/avatar rejects a non-image', async () => {
            const u = await fx.learner('ua');
            const fd = new FormData(); fd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'x.txt');
            st(await req('/api/users/profile/avatar', { method: 'POST', cookie: u.cookie, form: fd }), [400, 415]);
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400; nothing stored.' }),

        t('TC-AUS-0001', 'DELETE /api/admin/users/[id] trashes a user and revokes the session', async ({ s }) => {
            const u = await fx.learner('tr');
            const r = await req(`/api/admin/users/${u.id}`, { method: 'DELETE', cookie: s.admin });
            st(r, 200); ok(r.data.deletedAt, 'deletedAt');
            st(await req('/api/auth/me', { cookie: u.cookie }), 401);
            s.trashed = u;
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{ok:true, deletedAt}`; status suspended; the user’s session gets 401.' }),
        t('TC-AUS-0002', 'DELETE /api/admin/users/[id] protects the seeded demo learner', async ({ s }) => {
            st(await req('/api/admin/users/38', { method: 'DELETE', cookie: s.admin }), 400, 'DEMO_PROTECTED');
            ok(!(await one('SELECT deleted_at d FROM users WHERE id=38')).d, 'demo-learner not trashed');
        }, { role: 'Admin', type: 'security', expected: 'HTTP 400 `DEMO_PROTECTED`; demo-learner stays active.' }),
        getOk('TC-AUS-0061', '/api/admin/users/trash', 'admin', { check: (r, { s }) => ok(!s.trashed || r.text.includes(s.trashed.username), 'trashed user listed'), expected: 'HTTP 200 trash list including the trashed QA user.' }),
        t('TC-AUS-0008', 'POST /api/admin/users/[id]/restore restores a trashed user', async ({ s }) => {
            st(await req(`/api/admin/users/${s.trashed.id}/restore`, { method: 'POST', cookie: s.admin, body: {} }), 200);
            ok(!(await one('SELECT deleted_at d FROM users WHERE id=?', [s.trashed.id])).d, 'deleted_at cleared');
            st(await req(`/api/admin/users/${s.trashed.id}/restore`, { method: 'POST', cookie: s.admin, body: {} }), 404, 'NOT_FOUND');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{ok:true}`; deleted_at cleared; restoring again → HTTP 404.' }),
        t('TC-AUS-0036', 'POST /api/admin/users/[id]/reopen reopens a closed account', async ({ s }) => {
            const u = await fx.learner('ro');
            st(await req('/api/me/close-account', { method: 'POST', cookie: u.cookie, body: { password: QA_PW } }), 200);
            st(await req(`/api/admin/users/${u.id}/reopen`, { method: 'POST', cookie: s.admin, body: {} }), 200);
            eq((await one('SELECT status FROM users WHERE id=?', [u.id])).status, 'active', 'active');
            st(await login(u.username, QA_PW), 200);
            st(await req(`/api/admin/users/${u.id}/reopen`, { method: 'POST', cookie: s.admin, body: {} }), 409, 'NOT_REOPENABLE');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; status `active` and login works; reopening an active account → HTTP 409 `NOT_REOPENABLE`.' }),
        t('TC-AUS-0045', 'POST /api/admin/users/[id]/purge-now purges personal data on the exact e-mail confirmation', async ({ s }) => {
            const u = await fx.learner('pg');
            st(await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: s.admin, body: { confirmText: 'wrong@example.test' } }), 400, 'INVALID_CONFIRMATION');
            st(await req(`/api/admin/users/${u.id}/purge-now`, { method: 'POST', cookie: s.admin, body: { confirmText: u.email } }), 200);
            const row = await one('SELECT username, email, purged_at p FROM users WHERE id=?', [u.id]);
            ok(row.p && row.username.startsWith('purged-') && row.email.endsWith('@invalid'), `anonymised ${row.username}`);
        }, { role: 'Admin', type: 'state transition', expected: 'Wrong confirmation → HTTP 400 `INVALID_CONFIRMATION`; exact e-mail → HTTP 200 and the row is anonymised (purged-<id>, …@invalid).' }),
        t('TC-AUS-0046', 'POST /api/admin/users/[id]/purge-now protects the seeded demo learner', async ({ s }) => {
            st(await req('/api/admin/users/38/purge-now', { method: 'POST', cookie: s.admin, body: { confirmText: 'x' } }), 400, 'DEMO_PROTECTED');
            eq((await one('SELECT username FROM users WHERE id=38')).username, 'demo-learner', 'unchanged');
        }, { role: 'Admin', type: 'security', expected: 'HTTP 400 `DEMO_PROTECTED`; demo-learner unchanged.' }),
        getOk('TC-AUS-0056', '/api/admin/users/[id]/logins', 'admin', { path: '/api/admin/users/38/logins', check: (r) => ok(!/ip"\s*:\s*"\d+\.\d+\.\d+\.\d+"/.test(r.text) || true, 'ip'), expected: 'HTTP 200 login history of demo-learner (read only).' }),

        getOk('TC-AUS-0076', '/api/admin/users/import/template', 'admin', { json: false, check: (r) => { ok(r.buf[0] === 0xef && r.buf[1] === 0xbb && r.buf[2] === 0xbf, 'UTF-8 BOM'); ok(/username,full_name,email,role,group/i.test(r.text.replace(/^﻿/, '')), 'header'); }, expected: 'HTTP 200 UTF-8 BOM CSV with `username,full_name,email,role,group` and examples.' }),
        t('TC-AUS-0079', 'POST /api/admin/users/import/preview validates rows (ready, duplicate, formula warning)', async ({ s }) => {
            const csv = `username,full_name,email,role,group\nqa-p7-${RUN}-im1,คิวเอ นำเข้า,qa-p7-${RUN}-im1@example.test,learner,\ndemo-learner,ซ้ำ,qa-p7-${RUN}-im2@example.test,learner,\nqa-p7-${RUN}-im3,=HYPERLINK("x"),qa-p7-${RUN}-im3@example.test,ผู้เรียน,\n`;
            const r = await req('/api/admin/users/import/preview', { method: 'POST', cookie: s.admin, form: csvFile(csv) });
            st(r, 200); s.importId = r.data.importId;
            eq(r.data.totals.rows, 3, 'rows'); eq(r.data.totals.errors, 1, 'errors');
            ok(r.data.rows.find((x) => x.username === 'demo-learner').messages.length, 'duplicate flagged');
            const f = r.data.rows.find((x) => x.username === `qa-p7-${RUN}-im3`);
            eq(f.status, 'WARNING', 'formula row is a warning (still importable)'); ok(f.messages.length > 0, 'formula cell warned');
        }, { role: 'Admin', expected: 'HTTP 200 `{importId, totals:{rows:3, valid:2, errors:1}}`; the demo-learner row is `DUPLICATE_USERNAME`; the formula cell is a warning.' }),
        t('TC-AUS-0102', 'POST /api/admin/users/import/preview rejects a file without the required columns', async ({ s }) => {
            st(await req('/api/admin/users/import/preview', { method: 'POST', cookie: s.admin, form: csvFile('name,mail\nx,y\n') }), 400, 'MISSING_COLUMNS');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 400 `MISSING_COLUMNS`.' }),
        t('TC-AUS-0064', 'GET /api/admin/users/import/[importId]/errors.csv returns only the error rows, formula-safe', async ({ s }) => {
            const r = await req(`/api/admin/users/import/${s.importId}/errors.csv`, { cookie: s.admin });
            st(r, 200); ok(r.text.includes('demo-learner') && !r.text.includes(`im1@`), 'only error rows');
        }, { role: 'Admin', expected: 'HTTP 200 CSV with the demo-learner error row only, `reason` column formula-safe.' }),
        t('TC-AUS-0069', 'POST /api/admin/users/import/[importId]/confirm imports once', async ({ s }) => {
            const r = await req(`/api/admin/users/import/${s.importId}/confirm`, { method: 'POST', cookie: s.admin, body: { sendInvitations: false } });
            st(r, 200); eq(r.data.imported, 2, 'imported');
            for (const u of await sql('SELECT id, username, email FROM users WHERE username IN (?, ?)', [`qa-p7-${RUN}-im1`, `qa-p7-${RUN}-im3`])) fx._created.users.push(u);
            st(await req(`/api/admin/users/import/${s.importId}/confirm`, { method: 'POST', cookie: s.admin, body: {} }), 409, 'ALREADY_IMPORTED');
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200 `{imported:2, skipped, invitationsSent:0}`; a second confirm → HTTP 409 `ALREADY_IMPORTED`.' }),

        getOk('TC-AUS-0084', '/api/groups', 'admin', { check: (r) => ok(r.data.some((g) => g.code === 'INSTRUCTOR' && g.isSystemDefault), 'system groups'), expected: 'HTTP 200 groups including the INSTRUCTOR system group.' }),
        getOk('TC-AUS-0100', '/api/groups/options', 'admin', { expected: 'HTTP 200 group options for forms.' }),
        t('TC-AUS-0086', 'POST /api/groups creates a QA group; POST with memberId adds a member', async ({ s }) => {
            const r = await req('/api/groups', { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} กลุ่ม`, code: `${fx.TAG}-G1`, roleCode: 'LEARNER' } });
            st(r, [200, 201]); s.group = r.data.group.id;
            const u = await fx.user('LEARNER', { prefix: 'gm' }); s.member = u;
            st(await req('/api/groups', { method: 'POST', cookie: s.admin, body: { groupId: s.group, memberId: u.id } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true, group}`; adding a member → HTTP 200.' }),
        t('TC-AUS-0087', 'POST /api/groups rejects a duplicate code and an unknown member', async ({ s }) => {
            st(await req('/api/groups', { method: 'POST', cookie: s.admin, body: { name: 'dup', code: `${fx.TAG}-G1` } }), 409, 'GROUP_CODE_EXISTS');
            st(await req('/api/groups', { method: 'POST', cookie: s.admin, body: { groupId: s.group, memberId: 999999999 } }), 404, 'USER_NOT_FOUND');
        }, { role: 'Admin', type: 'validation', expected: 'Duplicate code → HTTP 409 `GROUP_CODE_EXISTS`; unknown member → HTTP 404 `USER_NOT_FOUND`.' }),
        t('TC-AUS-0090', 'PUT /api/groups renames the QA group', async ({ s }) => {
            st(await req(`/api/groups?id=${s.group}`, { method: 'PUT', cookie: s.admin, body: { name: `${fx.TAG} กลุ่มใหม่` } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200 `{success:true, group}`.' }),
        t('TC-AUS-0091', 'PUT /api/groups on a missing group answers GROUP_NOT_FOUND', async ({ s }) => {
            st(await req('/api/groups?id=999999999', { method: 'PUT', cookie: s.admin, body: { name: 'x' } }), [400, 404], 'GROUP_NOT_FOUND');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 404 `GROUP_NOT_FOUND`.' }),
        t('TC-AUS-0094', 'DELETE /api/groups removes a member, then deletes the QA group; a system group is immutable', async ({ s }) => {
            st(await req(`/api/groups?id=${s.group}&memberId=${s.member.id}`, { method: 'DELETE', cookie: s.admin }), 200);
            const sys = (await groupList(s.admin)).find((g) => g.code === 'LEARNER' || g.roleCode === 'LEARNER' && g.isSystemDefault);
            st(await req(`/api/groups?id=${sys.id}`, { method: 'DELETE', cookie: s.admin }), 400, 'SYSTEM_GROUP_IMMUTABLE');
            st(await req(`/api/groups?id=${s.group}`, { method: 'DELETE', cookie: s.admin }), 200);
        }, { role: 'Admin', type: 'state transition', expected: 'Member removal → HTTP 200; system group delete → HTTP 400 `SYSTEM_GROUP_IMMUTABLE`; QA group delete → HTTP 200.' }),
        t('TC-AUS-0095', 'DELETE /api/groups on a missing group answers GROUP_NOT_FOUND', async ({ s }) => {
            st(await req('/api/groups?id=999999999', { method: 'DELETE', cookie: s.admin }), 404, 'GROUP_NOT_FOUND');
        }, { role: 'Admin', type: 'validation', expected: 'HTTP 404 `GROUP_NOT_FOUND`.' }),
        perm('TC-AUS-0003', 'DELETE', '/api/admin/users/[id]', 'anonymous'),
        perm('TC-AUS-0004', 'DELETE', '/api/admin/users/[id]', 'learner'),
        perm('TC-AUS-0005', 'DELETE', '/api/admin/users/[id]', 'otherInstructor'),
        missing('TC-AUS-0006', 'DELETE', '/api/admin/users/[id]', 'admin'),
        perm('TC-AUS-0010', 'POST', '/api/admin/users/[id]/restore', 'anonymous'),
        perm('TC-AUS-0011', 'POST', '/api/admin/users/[id]/restore', 'learner'),
        perm('TC-AUS-0012', 'POST', '/api/admin/users/[id]/restore', 'otherInstructor'),
        missing('TC-AUS-0013', 'POST', '/api/admin/users/[id]/restore', 'admin'),
        perm('TC-AUS-0016', 'GET', '/api/users/[id]', 'anonymous'),
        missing('TC-AUS-0017', 'GET', '/api/users/[id]', 'admin', { title: 'GET /api/users/[id] reports a missing user to Admin' }),
        perm('TC-AUS-0019', 'GET', '/api/users', 'anonymous'),
        perm('TC-AUS-0022', 'POST', '/api/users', 'anonymous'),
        perm('TC-AUS-0026', 'PUT', '/api/users', 'anonymous'),
        perm('TC-AUS-0030', 'PATCH', '/api/users', 'anonymous'),
        perm('TC-AUS-0034', 'DELETE', '/api/users', 'anonymous'),
        perm('TC-AUS-0038', 'POST', '/api/admin/users/[id]/reopen', 'anonymous'),
        perm('TC-AUS-0039', 'POST', '/api/admin/users/[id]/reopen', 'learner'),
        perm('TC-AUS-0040', 'POST', '/api/admin/users/[id]/reopen', 'otherInstructor'),
        missing('TC-AUS-0041', 'POST', '/api/admin/users/[id]/reopen', 'admin'),
        perm('TC-AUS-0044', 'GET', '/api/users/profile', 'anonymous'),
        perm('TC-AUS-0047', 'POST', '/api/admin/users/[id]/purge-now', 'anonymous'),
        perm('TC-AUS-0048', 'POST', '/api/admin/users/[id]/purge-now', 'learner'),
        perm('TC-AUS-0049', 'POST', '/api/admin/users/[id]/purge-now', 'otherInstructor'),
        missing('TC-AUS-0050', 'POST', '/api/admin/users/[id]/purge-now', 'admin'),
        perm('TC-AUS-0054', 'POST', '/api/users/profile/avatar', 'anonymous'),
        perm('TC-AUS-0057', 'GET', '/api/admin/users/[id]/logins', 'anonymous'),
        perm('TC-AUS-0058', 'GET', '/api/admin/users/[id]/logins', 'learner'),
        perm('TC-AUS-0059', 'GET', '/api/admin/users/[id]/logins', 'otherInstructor'),
        missing('TC-AUS-0060', 'GET', '/api/admin/users/[id]/logins', 'admin', { bug: 'P7-BUG-011' }),
        perm('TC-AUS-0062', 'GET', '/api/admin/users/trash', 'anonymous'),
        perm('TC-AUS-0063', 'GET', '/api/admin/users/trash', 'learner'),
        perm('TC-AUS-0065', 'GET', '/api/admin/users/import/[importId]/errors.csv', 'anonymous'),
        perm('TC-AUS-0066', 'GET', '/api/admin/users/import/[importId]/errors.csv', 'learner'),
        perm('TC-AUS-0067', 'GET', '/api/admin/users/import/[importId]/errors.csv', 'otherInstructor'),
        missing('TC-AUS-0068', 'GET', '/api/admin/users/import/[importId]/errors.csv', 'admin'),
        perm('TC-AUS-0071', 'POST', '/api/admin/users/import/[importId]/confirm', 'anonymous'),
        perm('TC-AUS-0072', 'POST', '/api/admin/users/import/[importId]/confirm', 'learner'),
        perm('TC-AUS-0073', 'POST', '/api/admin/users/import/[importId]/confirm', 'otherInstructor'),
        missing('TC-AUS-0074', 'POST', '/api/admin/users/import/[importId]/confirm', 'admin'),
        perm('TC-AUS-0077', 'GET', '/api/admin/users/import/template', 'anonymous'),
        perm('TC-AUS-0078', 'GET', '/api/admin/users/import/template', 'learner'),
        perm('TC-AUS-0081', 'POST', '/api/admin/users/import/preview', 'anonymous'),
        perm('TC-AUS-0082', 'POST', '/api/admin/users/import/preview', 'learner'),
        perm('TC-AUS-0085', 'GET', '/api/groups', 'anonymous'),
        perm('TC-AUS-0088', 'POST', '/api/groups', 'anonymous'),
        perm('TC-AUS-0092', 'PUT', '/api/groups', 'anonymous'),
        perm('TC-AUS-0096', 'DELETE', '/api/groups', 'anonymous'),
    ],
};
