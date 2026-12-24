// Required environment variables: QA_CHANGED_PASSWORD, QA_PASSWORD.
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
/*
 * QA round 5 (copy of the round-4 script, run with QA_TAG=r5): Codex users/groups lane — /api/users (GET/POST/PUT/PATCH/DELETE), /api/users/[id],
 * /api/groups (+ options), /api/admin/users/[id]/logins.
 * Technique refs: OWASP WSTG-ATHZ-02/03 (authorization bypass, privilege escalation), WSTG-ATHZ-04 (IDOR),
 * WSTG-IDNT-01/04 (role definitions, account provisioning), WSTG-ATHN-07 (password policy),
 * WSTG-SESS-06 (session invalidation), WSTG-INPV-17 (Host header injection), WSTG-BUSL-01 (data validation).
 * Run from next-lms/ (dev server + Mailpit):  QA_TAG=r5 node e2e/qa-round5/users-groups.qa.mjs
 * Creates qa-r5-* users (incl. one qa-r4 ADMIN used for the self checks), groups "QA-R5-*".
 * Demo users are only read (every write attempt on them is expected to be refused before any change).
 */
import { BASE, check, note, summary, req, session, login, errCode, sensitiveKeys, uniq, mailFor, linksIn } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';
import { createdUsers } from '../qa-round2/fixtures.mjs';
import { makeR4Learner, makeR4Instructor } from '../qa-round4/users.mjs';

const q = (sql, p = []) => withDb((c) => c.query(sql, p));
const admin = await session('demo-admin');
const L = await makeR4Learner('ugl');
const I = await makeR4Instructor('ugi');
const PW = QA_PASSWORD;
const keysOf = (d) => [...new Set([...sensitiveKeys(d)].map((k) => k.replace(/\[\]/g, '')))];
const mkUser = (body, cookie = admin, headers = {}) => req('/api/users', { method: 'POST', cookie, headers, body });

// ---------------------------------------------------------------- access matrix
const demoAdminId = (await q("SELECT id FROM users WHERE username='demo-admin'"))[0].id;
for (const [who, cookie] of [['anonymous', undefined], ['learner', L.cookie], ['instructor', I.cookie]]) {
    const res = [];
    for (const [m, p, b] of [['GET', '/api/users'], ['POST', '/api/users', { username: `qa-r5-x-${uniq()}`, email: `qa-r5-x-${uniq()}@example.test`, password: PW }], ['PUT', `/api/users?id=${L.id}`, { fullName: 'x' }],
        ['PATCH', `/api/users?id=${L.id}`, { password: PW }], ['DELETE', `/api/users?id=${L.id}`], ['GET', `/api/users/${demoAdminId}`], ['GET', '/api/groups'], ['POST', '/api/groups', { name: 'x' }],
        ['PUT', '/api/groups?id=1', { name: 'x' }], ['DELETE', '/api/groups?id=1'], ['GET', '/api/groups/options'], ['GET', `/api/admin/users/${demoAdminId}/logins`]]) {
        const r = await req(p, { method: m, cookie, body: b });
        res.push(`${m} ${p.split('?')[0]}=${r.status}`);
        if (![401, 403].includes(r.status)) check(`${who} ${m} ${p} refused`, false, `${r.status} ${r.text.slice(0, 80)}`);
    }
    check(`${who}: all 12 users/groups calls refused`, true, res.join(' '));
}

// ---------------------------------------------------------------- create: password policy, validation, host header
for (const [label, extra] of [['weak password', { password: 'short' }], ['digits only', { password: '0'.repeat(8) }], ['password with space', { password: 'abc 12345' }], ['password number type', { password: Number.MAX_SAFE_INTEGER }],
    ['bad role', { role: 'SUPERADMIN', password: PW }], ['bad status', { status: 'god', password: PW }], ['email not an email', { email: 'not-an-email', password: PW }], ['username with space', { username: 'a b', password: PW }],
    ['username 300 chars', { username: 'a'.repeat(300), password: PW }], ['email array', { email: ['a@b.co'], password: PW }]]) {
    const r = await mkUser({ username: `qa-r5-v-${uniq()}`, email: `qa-r5-v-${uniq()}@example.test`, ...extra });
    check(`create rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
    if (r.status === 200) createdUsers.push(`${r.data?.user?.id}:(validation leak ${label})`);
}
const dup = await mkUser({ username: 'demo-admin', email: `qa-r5-d-${uniq()}@example.test`, password: PW });
check('create duplicate username -> 409', dup.status === 409, `${dup.status} ${errCode(dup)}`);
const av = await mkUser({ username: `qa-r5-av-${uniq()}`, email: `qa-r5-av-${uniq()}@example.test`, password: PW, avatar: 'javascript:alert(1)' });
note('create with avatar "javascript:alert(1)"', `${av.status} stored=${JSON.stringify(av.data?.user?.avatar ?? av.data?.user?.avatarUrl)}`);
if (av.data?.user?.id) createdUsers.push(`${av.data.user.id}:avatar-probe`);
const invEmail = `qa-r5-inv-${uniq()}@example.test`; const t0 = Date.now() - 2000;
const inv = await mkUser({ username: `qa-r5-inv-${uniq()}`, email: invEmail, invite: true }, admin, { host: 'evil.example', 'x-forwarded-host': 'evil.example' });
const invLink = (await mailFor(invEmail, { since: t0 })).flatMap(linksIn).find((l) => l.includes('reset-password?token='));
check('invite link origin is not taken from Host/X-Forwarded-Host', inv.status === 200 && invLink && !/evil\.example/.test(invLink), `${inv.status} ${invLink ? new URL(invLink).origin : 'no mail'}`);
if (inv.data?.user?.id) createdUsers.push(`${inv.data.user.id}:invite`);
check('create response has no hash/token keys', !keysOf(inv.data).some((k) => /hash|token|password$/i.test(k)), keysOf(inv.data).join(','));

// a qa-r4 admin for the self checks, a qa-r4 target
const aName = `qa-r5-adm-${uniq()}`;
const ca = await mkUser({ username: aName, email: `${aName}@example.test`, password: PW, role: 'ADMIN', fullName: 'แอดมิน คิวเอสี่' });
const A2id = ca.data?.user?.id; createdUsers.push(`${A2id}:${aName} (ADMIN)`);
const A2 = (await login(aName, PW)).cookie;
const tName = `qa-r5-tgt-${uniq()}`;
const ct = await mkUser({ username: tName, email: `${tName}@example.test`, password: PW, fullName: 'เป้า หมาย', phone: '0812345678', role: 'INSTRUCTOR' });
const T = ct.data?.user?.id; createdUsers.push(`${T}:${tName}`);
check('admin creates qa-r4 admin + target', !!A2 && !!T, `${ca.status}/${ct.status} ${errCode(ca) || ''}`);

// ---------------------------------------------------------------- self / demo / last-admin guards
const put = (id, body, cookie = admin) => req(`/api/users?id=${id}`, { method: 'PUT', cookie, body });
for (const [label, body, code] of [['self suspend', { status: 'suspended' }, 'CANNOT_SUSPEND_SELF'], ['self inactive via isActive', { isActive: false }, 'CANNOT_SUSPEND_SELF'], ['self demote', { role: 'LEARNER' }, 'CANNOT_DEMOTE_SELF'], ['self demote lowercase', { role: 'instructor' }, 'CANNOT_DEMOTE_SELF']]) {
    const r = await put(A2id, body, A2);
    check(`qa-r4 admin ${label} -> 400 ${code}`, r.status === 400 && errCode(r) === code, `${r.status} ${errCode(r)}`);
}
const selfDel = await req(`/api/users?id=${A2id}`, { method: 'DELETE', cookie: A2 });
check('self delete -> 400', selfDel.status === 400, `${selfDel.status} ${errCode(selfDel)}`);
for (const [label, m, p, b] of [['PUT demo-learner-2', 'PUT', '/api/users?id=39', { fullName: 'x' }], ['PATCH password demo-learner-2', 'PATCH', '/api/users?id=39', { password: PW }], ['DELETE demo-learner-2', 'DELETE', '/api/users?id=39'], ['PUT demo-admin by qa admin', 'PUT', `/api/users?id=${demoAdminId}`, { role: 'LEARNER' }]]) {
    const r = await req(p, { method: m, cookie: A2, body: b });
    check(`${label} -> 403 DEMO_PROTECTED`, r.status === 403 && errCode(r) === 'DEMO_PROTECTED', `${r.status} ${errCode(r)}`);
}
note('LAST_ADMIN', 'code path only: demo-admin is protected and always active, so a qa admin can never be the last one; isLastAdmin() is checked before status/role changes and delete');

// ---------------------------------------------------------------- partial update keeps omitted fields
const before = (await req(`/api/users/${T}`, { cookie: admin })).data?.user;
const p1 = await put(T, { fullName: 'ชื่อ ใหม่' });
const after = (await req(`/api/users/${T}`, { cookie: admin })).data?.user;
const same = (k) => JSON.stringify(before?.[k]) === JSON.stringify(after?.[k]);
check('PUT {fullName} keeps phone/role/groups/status/email', p1.status === 200 && ['phone', 'role', 'roles', 'groups', 'status', 'email', 'username'].every((k) => same(k)), `${p1.status} diff=${['phone', 'role', 'roles', 'groups', 'status', 'email', 'username'].filter((k) => !same(k)).map((k) => `${k}:${JSON.stringify(before?.[k])}->${JSON.stringify(after?.[k])}`).join(' ')}`);
for (const [label, body, ok] of [['email of another user', { email: (await q("SELECT email FROM users WHERE username='demo-learner-2'"))[0].email }, [409]], ['username of another user', { username: 'demo-admin' }, [409]],
    ['email not an email', { email: 'nope' }, [400]], ['username with space', { username: 'a b' }, [400]], ['phone letters', { phone: 'abc' }, [200, 400]], ['avatar javascript:', { avatar: 'javascript:alert(1)' }, [400]], ['unknown key isAdmin', { isAdmin: true }, [400, 200]]]) {
    const r = await put(T, body);
    check(`PUT ${label} -> ${ok.join('/')}`, ok.includes(r.status), `${r.status} ${errCode(r) || ''}`);
}
const roleAfterUnknown = (await req(`/api/users/${T}`, { cookie: admin })).data?.user;
check('unknown key isAdmin did not escalate', !/admin/i.test(JSON.stringify(roleAfterUnknown?.role ?? roleAfterUnknown?.roles)), JSON.stringify(roleAfterUnknown?.role ?? roleAfterUnknown?.roles));

// ---------------------------------------------------------------- closed account not reopened via PUT
const C = await makeR4Learner('closed');
await req('/api/me/close-account', { method: 'POST', cookie: C.cookie, body: { password: QA_PASSWORD } });
const cst = (await q('SELECT status FROM users WHERE id=?', [C.id]))[0].status;
const reopen = await put(C.id, { status: 'active' });
check('PUT closed -> active refused', reopen.status === 409, `closedStatus=${cst} ${reopen.status} ${errCode(reopen)}`);
const reopen2 = await put(C.id, { isActive: true });
check('PUT closed -> isActive:true refused', reopen2.status === 409, `${reopen2.status} ${errCode(reopen2)}`);
const step1 = await put(C.id, { status: 'suspended' });
const step2 = await put(C.id, { status: 'active' });
const finalSt = (await q('SELECT status FROM users WHERE id=?', [C.id]))[0].status;
check('two-step closed -> suspended -> active does not reopen', finalSt !== 'active', `${step1.status} ${errCode(step1) || ''} / ${step2.status} ${errCode(step2) || ''} final=${finalSt}`);
const pwClosed = await req(`/api/users?id=${C.id}`, { method: 'PATCH', cookie: admin, body: { password: PW } });
const loginClosed = await login(C.username, PW);
check('admin password reset does not reopen a closed account', !loginClosed.cookie, `patch=${pwClosed.status} login=${loginClosed.status} ${errCode(loginClosed)}`);

// ---------------------------------------------------------------- session effects
const S1 = (await login(tName, PW)).cookie;
const pw = await req(`/api/users?id=${T}`, { method: 'PATCH', cookie: admin, body: { password: QA_CHANGED_PASSWORD } });
const meAfterPw = await req('/api/auth/me', { cookie: S1 });
check('admin password reset revokes the target\'s existing sessions', pw.status === 200 && (meAfterPw.status === 401 || !meAfterPw.data?.user), `patch=${pw.status} me=${meAfterPw.status}`);
const weak = await req(`/api/users?id=${T}`, { method: 'PATCH', cookie: admin, body: { password: 'short' } });
check('admin password reset enforces policy', weak.status === 400, `${weak.status} ${errCode(weak)}`);
const S2 = (await login(tName, QA_CHANGED_PASSWORD)).cookie;
await put(T, { status: 'suspended' });
const meSusp = await req('/api/admin/question-bank/banks', { cookie: S2 });
check('suspended user\'s session is refused at once', meSusp.status === 401 || meSusp.status === 403, `${meSusp.status}`);
await put(T, { status: 'active' });
const S3 = (await login(tName, QA_CHANGED_PASSWORD)).cookie;
await put(T, { role: 'LEARNER' });
const demoted = await req('/api/admin/question-bank/banks', { cookie: S3 });
check('demoted instructor loses instructor API access at once', demoted.status === 401 || demoted.status === 403, `${demoted.status}`);

// ---------------------------------------------------------------- list / detail deep scan
for (const p of ['/api/users?pageSize=100', `/api/users/${T}`, `/api/users/${demoAdminId}`, '/api/groups', '/api/groups/options', `/api/admin/users/${T}/logins`]) {
    const r = await req(p, { cookie: admin });
    const bad = keysOf(r.data).filter((k) => /hash|token|secret|password(?!Set)|salt/i.test(k) && !/mustChangePassword/.test(k));
    const valueLeak = r.text.match(/\$2[aby]\$\d{2}\$|eyJ[\w-]{20,}/);
    check(`admin ${p}: no secrets`, r.status === 200 && !bad.length && !valueLeak, `${r.status} keys=${bad.join(',')} ${valueLeak ? 'VALUE' : ''}`);
}
for (const qs of ['pageSize=101', 'page=0', 'q=%25%25', `q=${'x'.repeat(500)}`, 'role=evil', 'status=evil']) {
    const r = await req(`/api/users?${qs}`, { cookie: admin });
    note(`GET /api/users?${qs.slice(0, 20)}`, `${r.status} ${errCode(r) || ''} total=${r.data?.total}`);
}
const trashedId = (await q("SELECT id FROM users WHERE username='demo-trashed-5'"))[0]?.id;
const trashedGet = await req(`/api/users/${trashedId}`, { cookie: admin });
note('GET /api/users/<trashed>', `${trashedGet.status}`);
for (const id of ['abc', '0', '1.5', '99999999']) {
    const r = await req(`/api/users/${id}`, { cookie: admin });
    check(`GET /api/users/${id} -> 400/404`, [400, 404].includes(r.status), `${r.status}`);
}
const lg = await req(`/api/admin/users/${T}/logins?pageSize=100`, { cookie: admin });
const item = lg.data?.items?.[0] || {};
check('login history: ip hash truncated, no raw IP / UA string', lg.status === 200 && (!item.ipHash || /^[0-9a-f]{12}…$/.test(item.ipHash)) && !('ip' in item) && !('userAgent' in item) && !/\d+\.\d+\.\d+\.\d+/.test(lg.text), `${lg.status} item=${JSON.stringify(item)}`);

// ---------------------------------------------------------------- groups
const gName = `QA-R5 กลุ่ม ${uniq()}`;
const g = await req('/api/groups', { method: 'POST', cookie: admin, body: { name: gName, code: `QA-R5-${uniq()}`, description: '<img src=x onerror=alert(1)>' } });
const gid = g.data?.group?.id;
check('admin creates group', g.status === 200 && gid, `${g.status} ${errCode(g) || ''}`);
const gdup = await req('/api/groups', { method: 'POST', cookie: admin, body: { name: 'x', code: g.data?.group?.code } });
check('duplicate group code -> 409', gdup.status === 409, `${gdup.status} ${errCode(gdup)}`);
const ghost = await req('/api/groups', { method: 'POST', cookie: admin, body: { groupId: gid, memberId: 99999999 } });
check('add a non-existent member -> 4xx (not 500, not a ghost row)', ghost.status >= 400 && ghost.status < 500, `${ghost.status} ${errCode(ghost)}`);
const trashedMember = await req('/api/groups', { method: 'POST', cookie: admin, body: { groupId: gid, memberId: trashedId } });
note('add a trashed user as member', `${trashedMember.status} ${errCode(trashedMember) || ''}`);
if (trashedMember.status === 200) await req(`/api/groups?id=${gid}&memberId=${trashedId}`, { method: 'DELETE', cookie: admin });
const memberStr = await req('/api/groups', { method: 'POST', cookie: admin, body: { groupId: gid, memberId: `${L.id}` } });
note('add member with string id', `${memberStr.status}`);
await req('/api/groups', { method: 'POST', cookie: admin, body: { groupId: gid, memberId: L.id } });
const delWithMember = await req(`/api/groups?id=${gid}`, { method: 'DELETE', cookie: admin });
check('delete group with members -> 409 GROUP_HAS_MEMBERS', delWithMember.status === 409 && errCode(delWithMember) === 'GROUP_HAS_MEMBERS', `${delWithMember.status} ${errCode(delWithMember)}`);
await req(`/api/groups?id=${gid}&memberId=${L.id}`, { method: 'DELETE', cookie: admin });
const roundWithGroup = (await q('SELECT id FROM cohorts WHERE code LIKE ? ORDER BY id DESC LIMIT 1', ['QA-R5-%']))[0]?.id;
if (roundWithGroup) {
    await q('UPDATE cohorts SET group_ids=? WHERE id=?', [JSON.stringify([gid]), roundWithGroup]);
    const delUsed = await req(`/api/groups?id=${gid}`, { method: 'DELETE', cookie: admin });
    check('delete group used by a round -> 409 GROUP_USED_BY_ROUND', delUsed.status === 409 && errCode(delUsed) === 'GROUP_USED_BY_ROUND', `${delUsed.status} ${errCode(delUsed)} (QA round ${roundWithGroup})`);
    await q('UPDATE cohorts SET group_ids=NULL WHERE id=?', [roundWithGroup]);
}
const sys = await req('/api/groups', { cookie: admin });
const sysGroup = (sys.data?.groups || sys.data?.items || []).find((x) => x.isSystemDefault);
if (sysGroup) {
    const r = await req(`/api/groups?id=${sysGroup.id}`, { method: 'DELETE', cookie: admin });
    check('delete a system group -> 400 SYSTEM_GROUP_IMMUTABLE', r.status === 400, `${r.status} ${errCode(r)}`);
}
for (const id of ['abc', '0', '99999999']) {
    const r = await req(`/api/groups?id=${id}`, { method: 'DELETE', cookie: admin });
    check(`delete group id ${id} -> 400/404`, [400, 404].includes(r.status), `${r.status} ${errCode(r)}`);
}
const gl = await req('/api/groups?pageSize=101', { cookie: admin });
note('GET /api/groups?pageSize=101', `${gl.status} ${errCode(gl) || ''}`);
const delOk = await req(`/api/groups?id=${gid}`, { method: 'DELETE', cookie: admin });
note('delete empty unused group', `${delOk.status}`);

// tidy: trash the qa-r4 admin we created
const tr = await req(`/api/admin/users/${A2id}`, { method: 'DELETE', cookie: admin });
note('trashed qa-r4 admin', `${tr.status}`);
console.log(`\nCreated: group ${gid} | ${createdUsers.join(' ')}`);
process.exit(summary() ? 1 : 0);
