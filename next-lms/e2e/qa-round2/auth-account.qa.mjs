// Required environment variables: QA_CHANGED_PASSWORD, QA_OTHER_PASSWORD, QA_PASSWORD, QA_SECOND_PASSWORD, QA_WRONG_PASSWORD.
const QA_CHANGED_PASSWORD = process.env.QA_CHANGED_PASSWORD;
if (!QA_CHANGED_PASSWORD) throw new Error('QA_CHANGED_PASSWORD is required.');
const QA_OTHER_PASSWORD = process.env.QA_OTHER_PASSWORD;
if (!QA_OTHER_PASSWORD) throw new Error('QA_OTHER_PASSWORD is required.');
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) throw new Error('QA_PASSWORD is required.');
const QA_SECOND_PASSWORD = process.env.QA_SECOND_PASSWORD;
if (!QA_SECOND_PASSWORD) throw new Error('QA_SECOND_PASSWORD is required.');
const QA_WRONG_PASSWORD = process.env.QA_WRONG_PASSWORD;
if (!QA_WRONG_PASSWORD) throw new Error('QA_WRONG_PASSWORD is required.');
/*
 * QA round 2: auth + account self-service + admin trash/purge (live HTTP, real local DB, Mailpit).
 * Run from next-lms/ (dev server on :3000, Mailpit on :8025):
 *   node e2e/qa-round2/auth-account.qa.mjs
 * Creates throwaway users qa-r2-*@example.test (listed at the end). Never touches demo-* rows
 * except reading them; demo-closed / demo-trashed-5 are used read-only for login checks.
 */
import { BASE, PW, check, note, summary, req, login, session, errCode, sensitiveKeys, mailFor, linksIn, uniq, randIp, sleep } from './lib.mjs';
import { withDb } from './db.mjs';

const created = [];
const GOOD_PW = QA_PASSWORD;
const xh = () => ({ 'x-forwarded-for': randIp() });

async function register(email, extra = {}) {
    return req('/api/auth/register', { method: 'POST', headers: xh(), body: { email, password: GOOD_PW, fullName: 'คิวเอ ทดสอบ', ...extra } });
}
async function verifyLinkFor(email, since) {
    const msgs = await mailFor(email, { since });
    for (const m of msgs) for (const l of linksIn(m)) if (l.includes('verify-email?token=')) return l;
    return null;
}
async function userRow(email) {
    return withDb(async (c) => (await c.query('SELECT id, username, status, email_verified, token_version, deleted_at FROM users WHERE email = ?', [email]))[0]);
}

// ---------------------------------------------------------------- register / enumeration
const tag = uniq();
const emailA = `qa-r2-a-${tag}@example.test`;
const t0 = Date.now() - 2000;
const rNew = await register(emailA);
created.push(emailA);
check('register new -> 200 verificationRequired', rNew.status === 200 && rNew.data?.verificationRequired === true && !rNew.data?.user, `${rNew.status} ${rNew.text.slice(0, 120)}`);
const [demoEmail] = await withDb(async (c) => (await c.query("SELECT email FROM users WHERE username='demo-learner-2'")).map((r) => r.email));
const rDup = await register(demoEmail);
check('register existing email -> identical body', rDup.status === rNew.status && rDup.text === rNew.text, `${rDup.status} same=${rDup.text === rNew.text}`);
// Timing: 4 samples each
const tNew = []; const tOld = [];
for (let i = 0; i < 4; i += 1) {
    const e = `qa-r2-t${i}-${tag}@example.test`; created.push(e);
    tNew.push((await register(e)).ms);
    tOld.push((await register(demoEmail)).ms);
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
check('register timing new vs existing within 2x', Math.max(med(tNew), med(tOld)) < 2 * Math.min(med(tNew), med(tOld)) + 150, `new=${tNew.join(',')} existing=${tOld.join(',')}`);
const rowA = await userRow(emailA);
check('generated username = <local>-<6>', rowA && /^qa-r2-a-[a-z0-9]+-[a-z0-9]{6}$/i.test(rowA.username), rowA?.username);
const rTaken = await register(`qa-r2-b-${tag}@example.test`, { username: 'demo-admin' });
check('register taken username -> 409 USERNAME_TAKEN', rTaken.status === 409 && errCode(rTaken) === 'USERNAME_TAKEN', `${rTaken.status} ${errCode(rTaken)}`);
for (const [label, extra] of [
    ['username with space', { username: 'a b c' }], ['username 31 chars', { username: 'a'.repeat(31) }], ['username array', { username: ['abc'] }],
    ['password number', { password: Number.MAX_SAFE_INTEGER }], ['password digits only', { password: '0'.repeat(8) }], ['password with space', { password: 'abc 12345' }],
    ['password 73', { password: `a1${'x'.repeat(71)}` }], ['email object', { email: { a: 1 } }], ['fullName 500', { fullName: 'ก'.repeat(500) }],
]) {
    const r = await req('/api/auth/register', { method: 'POST', headers: xh(), body: { email: `qa-r2-v-${uniq()}@example.test`, password: GOOD_PW, ...extra } });
    check(`register rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
    if (r.status === 200) created.push('(validation leak)');
}
const rArr = await req('/api/auth/register', { method: 'POST', headers: xh(), body: [emailA] });
check('register array body -> 400', rArr.status === 400, `${rArr.status} ${errCode(rArr)}`);

// ---------------------------------------------------------------- unverified login
const rUnv = await login(rowA.username, GOOD_PW);
check('login unverified right pw -> 403 EMAIL_NOT_VERIFIED', rUnv.status === 403 && errCode(rUnv) === 'EMAIL_NOT_VERIFIED', `${rUnv.status} ${errCode(rUnv)}`);
const rUnvBad = await login(rowA.username, QA_WRONG_PASSWORD);
check('login unverified WRONG pw -> 401 INVALID_CREDENTIALS (no status leak)', rUnvBad.status === 401 && errCode(rUnvBad) === 'INVALID_CREDENTIALS', `${rUnvBad.status} ${errCode(rUnvBad)}`);
const rUnvEmail = await login(emailA, GOOD_PW);
note('login by email (unverified)', `${rUnvEmail.status} ${errCode(rUnvEmail)}`);

// ---------------------------------------------------------------- verification links
const link = await verifyLinkFor(emailA, t0);
check('verification email arrives with link', !!link, link ? new URL(link).origin : 'none');
const tokenA = link ? new URL(link).searchParams.get('token') : '';
const vBad = await req(`/api/auth/verify-email?token=${tokenA.slice(0, -2)}xx`);
check('verify tampered token -> 303 invalid', vBad.status === 303 && /status=invalid/.test(vBad.headers.get('location') || ''), `${vBad.status} ${vBad.headers.get('location')}`);
const vHost = await req(`/api/auth/verify-email?token=garbage`, { headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } });
check('verify redirect ignores Host/X-Forwarded-Host', !/evil\.example|0\.0\.0\.0/.test(vHost.headers.get('location') || ''), vHost.headers.get('location'));
const vOk = await req(`/api/auth/verify-email?token=${tokenA}`);
check('verify good token -> 303 ok', vOk.status === 303 && /status=ok/.test(vOk.headers.get('location') || ''), `${vOk.status} ${vOk.headers.get('location')}`);
const vReuse = await req(`/api/auth/verify-email?token=${tokenA}`, { headers: { accept: 'application/json' } });
check('verify reuse on verified account -> ok (json)', vReuse.status === 200 && vReuse.data?.verified === true, `${vReuse.status} ${vReuse.text.slice(0, 100)}`);
// expired: new user, expire its token in DB
const emailE = `qa-r2-e-${tag}@example.test`; created.push(emailE);
const tE = Date.now() - 2000;
await register(emailE);
const linkE = await verifyLinkFor(emailE, tE);
const uE = await userRow(emailE);
await withDb((c) => c.query('UPDATE email_verification_tokens SET expires_at = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE user_id = ?', [uE.id]));
const vExp = await req(`/api/auth/verify-email?token=${new URL(linkE).searchParams.get('token')}`);
check('verify expired token -> 303 expired', /status=expired/.test(vExp.headers.get('location') || ''), `${vExp.status} ${vExp.headers.get('location')}`);
const uE2 = await userRow(emailE);
check('expired token does not verify', uE2.email_verified === 0 || uE2.email_verified === false, `email_verified=${uE2.email_verified}`);
const vExpJ = await req(`/api/auth/verify-email?token=${new URL(linkE).searchParams.get('token')}`, { headers: { accept: 'application/json' } });
check('verify expired (json) -> 400 VERIFICATION_TOKEN_EXPIRED', vExpJ.status === 400 && errCode(vExpJ) === 'VERIFICATION_TOKEN_EXPIRED', `${vExpJ.status} ${errCode(vExpJ)}`);
for (const t of ['', 'a'.repeat(5000), '%00', '../../etc', "' OR 1=1 --"]) {
    const r = await req(`/api/auth/verify-email?token=${encodeURIComponent(t)}`, { headers: { accept: 'application/json' } });
    check(`verify weird token ${JSON.stringify(t.slice(0, 12))} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
// resend wrong types
for (const b of [{ email: ['a@b.co'] }, { email: 1 }, {}]) {
    const r = await req('/api/auth/resend-verification', { method: 'POST', headers: xh(), body: b });
    check(`resend-verification bad body ${JSON.stringify(b)} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}

// ---------------------------------------------------------------- login ACCOUNT_CLOSED / trashed
const closedRight = await login('demo-closed', PW);
check('closed account + right pw -> 403 ACCOUNT_CLOSED', closedRight.status === 403 && errCode(closedRight) === 'ACCOUNT_CLOSED', `${closedRight.status} ${errCode(closedRight)}`);
const closedWrong = await login('demo-closed', QA_WRONG_PASSWORD);
check('closed account + wrong pw -> 401 INVALID_CREDENTIALS', closedWrong.status === 401 && errCode(closedWrong) === 'INVALID_CREDENTIALS', `${closedWrong.status} ${errCode(closedWrong)}`);
const trashedRight = await login('demo-trashed-5', PW);
check('trashed account + right pw -> 401 INVALID_CREDENTIALS (not ACCOUNT_CLOSED)', trashedRight.status === 401 && !trashedRight.cookie, `${trashedRight.status} ${errCode(trashedRight)}`);
for (const b of [{ username: ['demo-admin'], password: PW }, { username: 'demo-admin', password: { $ne: 1 } }, { username: { $gt: '' }, password: PW }]) {
    const r = await req('/api/auth/login', { method: 'POST', headers: xh(), body: b });
    check(`login type confusion ${JSON.stringify(b).slice(0, 50)} -> 4xx no cookie`, r.status >= 400 && r.status < 500 && !r.setCookie.join('').includes('lms_session=ey'), `${r.status} ${errCode(r)}`);
}

// ---------------------------------------------------------------- reset password
const tR = Date.now() - 2000;
const fp = await req('/api/auth/forgot-password', { method: 'POST', headers: { ...xh(), host: 'evil.example', 'x-forwarded-host': 'evil.example' }, body: { email: emailA } });
check('forgot-password -> 200 generic', fp.status === 200, `${fp.status}`);
const fpMissing = await req('/api/auth/forgot-password', { method: 'POST', headers: xh(), body: { email: `nobody-${tag}@example.test` } });
check('forgot-password unknown email -> same body', fpMissing.status === fp.status && fpMissing.text === fp.text, `${fpMissing.status}`);
let resetLink = null;
for (const m of await mailFor(emailA, { since: tR })) for (const l of linksIn(m)) if (l.includes('reset-password?token=')) resetLink = l;
check('reset link arrives', !!resetLink, resetLink ? new URL(resetLink).origin : 'none');
check('reset link origin not attacker Host (host header poisoning)', resetLink && !/evil\.example/.test(resetLink), resetLink ? new URL(resetLink).origin : 'none');
const rtoken = resetLink ? new URL(resetLink).searchParams.get('token') : '';
// make A login-able first to capture an old cookie
const loginA1 = await login(rowA.username, GOOD_PW);
check('verified user A logs in', !!loginA1.cookie, `${loginA1.status}`);
const weak = await req('/api/auth/reset-password', { method: 'POST', headers: xh(), body: { token: rtoken, password: 'short', confirmPassword: 'short' } });
check('reset weak pw -> 400 INVALID_PASSWORD', weak.status === 400 && errCode(weak) === 'INVALID_PASSWORD', `${weak.status} ${errCode(weak)}`);
const mism = await req('/api/auth/reset-password', { method: 'POST', headers: xh(), body: { token: rtoken, password: QA_CHANGED_PASSWORD, confirmPassword: QA_OTHER_PASSWORD } });
check('reset mismatch -> 400 PASSWORD_MISMATCH', mism.status === 400 && errCode(mism) === 'PASSWORD_MISMATCH', `${mism.status} ${errCode(mism)}`);
const NEWPW = QA_CHANGED_PASSWORD;
const good = await req('/api/auth/reset-password', { method: 'POST', headers: xh(), body: { token: rtoken, password: NEWPW, confirmPassword: NEWPW } });
check('reset after rejected attempts still works (token not burned)', good.status === 200, `${good.status} ${errCode(good)}`);
const again = await req('/api/auth/reset-password', { method: 'POST', headers: xh(), body: { token: rtoken, password: QA_OTHER_PASSWORD, confirmPassword: QA_OTHER_PASSWORD } });
check('reset token reuse -> 400 INVALID_RESET_TOKEN', again.status === 400 && errCode(again) === 'INVALID_RESET_TOKEN', `${again.status} ${errCode(again)}`);
const meOld = await req('/api/auth/me', { cookie: loginA1.cookie });
check('old cookie rejected after reset', meOld.status === 401 || !meOld.data?.user, `${meOld.status}`);

// ---------------------------------------------------------------- password change / tokenVersion
const a2 = await login(rowA.username, NEWPW);
const a3 = await login(rowA.username, NEWPW);
check('login after reset', !!a2.cookie && !!a3.cookie, `${a2.status}`);
const wrongCur = await req('/api/me/password', { method: 'POST', cookie: a2.cookie, body: { currentPassword: QA_WRONG_PASSWORD, newPassword: QA_SECOND_PASSWORD } });
check('change pw wrong current -> 400 WRONG_PASSWORD', wrongCur.status === 400 && errCode(wrongCur) === 'WRONG_PASSWORD', `${wrongCur.status} ${errCode(wrongCur)}`);
const extraKey = await req('/api/me/password', { method: 'POST', cookie: a2.cookie, body: { currentPassword: NEWPW, newPassword: QA_SECOND_PASSWORD, role: 'admin' } });
check('change pw unknown key rejected', extraKey.status === 400, `${extraKey.status} ${errCode(extraKey)}`);
// If the unknown key was accepted the password is now <QA_SECOND_PASSWORD> and a2 is revoked; continue from there.
let curPw = NEWPW; let a2c = a2.cookie;
if (extraKey.status === 200) { curPw = QA_SECOND_PASSWORD; a2c = `lms_session=${(extraKey.setCookie.join(',').match(/lms_session=([^;\s,]+)/) || [])[1]}`; }
const PW3 = QA_SECOND_PASSWORD;
const chg = await req('/api/me/password', { method: 'POST', cookie: a2c, body: { currentPassword: curPw, newPassword: PW3 } });
const newCookie = (chg.setCookie.join(',').match(/lms_session=([^;\s,]+)/) || [])[1];
check('change pw -> 200 + new cookie', chg.status === 200 && !!newCookie, `${chg.status} ${errCode(chg)}`);
const meA3 = await req('/api/auth/me', { cookie: a3.cookie });
check('other device cookie rejected after pw change', meA3.status === 401 || !meA3.data?.user, `${meA3.status}`);
const meA2 = await req('/api/auth/me', { cookie: a2c });
check('caller OLD cookie rejected after pw change', meA2.status === 401 || !meA2.data?.user, `${meA2.status}`);
const meNew = await req('/api/auth/me', { cookie: `lms_session=${newCookie}` });
check('re-issued cookie works', meNew.status === 200 && !!meNew.data?.user, `${meNew.status}`);
const meNewKeys = [...sensitiveKeys(meNew.data)];
note('/api/auth/me keys matching sensitive regex (own session)', meNewKeys.join(',') || 'none');
// old cookie on a protected API (not only /me)
const notesOld = await req('/api/notes', { cookie: a3.cookie });
check('old cookie on /api/notes -> 401', notesOld.status === 401, `${notesOld.status}`);
// auth/touch with old cookie must not re-issue a fresh cookie
const touchOld = await req('/api/auth/touch', { method: 'POST', cookie: a3.cookie });
check('auth/touch with revoked cookie does not mint a session', !touchOld.setCookie.join(',').match(/lms_session=ey/), `${touchOld.status} setCookie=${touchOld.setCookie.length}`);

// sign-out-everywhere
const b1 = await login(rowA.username, PW3); const b2 = await login(rowA.username, PW3);
const soe = await req('/api/me/sign-out-everywhere', { method: 'POST', cookie: b1.cookie });
check('sign-out-everywhere -> 200', soe.status === 200, `${soe.status}`);
const meB1 = await req('/api/auth/me', { cookie: b1.cookie }); const meB2 = await req('/api/auth/me', { cookie: b2.cookie });
check('both cookies rejected after sign-out-everywhere', (meB1.status === 401 || !meB1.data?.user) && (meB2.status === 401 || !meB2.data?.user), `${meB1.status}/${meB2.status}`);

// ---------------------------------------------------------------- profile / prefs / export
const c1 = (await login(rowA.username, PW3)).cookie;
const prof = await req('/api/me/profile', { cookie: c1 });
check('GET profile 200', prof.status === 200, `${prof.status} keys=${Object.keys(prof.data?.profile || {}).join(',')}`);
for (const [label, body] of [
    ['firstName number', { firstName: 5 }], ['firstName 101', { firstName: 'ก'.repeat(101) }], ['phone 21', { phone: '1'.repeat(21) }],
    ['email change', { email: 'x@y.z' }], ['unknown key role', { role: 'admin' }], ['array body', [1]], ['null body', null],
    ['organization object', { organization: { a: 1 } }],
]) {
    const r = await req('/api/me/profile', { method: 'PATCH', cookie: c1, body });
    check(`PATCH profile rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const okP = await req('/api/me/profile', { method: 'PATCH', cookie: c1, body: { firstName: '<img src=x onerror=alert(1)>', lastName: 'ทดสอบ' } });
note('PATCH profile with HTML in firstName', `${okP.status} stored=${JSON.stringify(okP.data?.profile?.firstName)}`);
for (const [label, body] of [['string bool', { courseReminders: 'false', certificateIssued: true, newCourseAnnouncements: true }], ['extra key', { courseReminders: true, x: 1 }], ['number', { courseReminders: 0 }]]) {
    const r = await req('/api/me/notification-prefs', { method: 'PUT', cookie: c1, body });
    check(`PUT prefs rejects ${label}`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const ex = await req('/api/me/data-export', { method: 'POST', cookie: c1 });
const exKeys = [...sensitiveKeys(ex.data)];
const badExKeys = exKeys.filter((k) => /password|hash|token|secret/i.test(k));
check('data-export 200 attachment', ex.status === 200 && /attachment/.test(ex.headers.get('content-disposition') || ''), `${ex.status} ${ex.headers.get('content-disposition')}`);
check('data-export has no hash/token/secret keys', badExKeys.length === 0, badExKeys.join(',') || `sensitive-regex keys: ${exKeys.join(',')}`);
const exGet = await req('/api/me/data-export', { cookie: c1 });
note('GET data-export', `${exGet.status}`);
// demo-learner export must not contain other users
const dl = await session('demo-learner');
const exDL = await req('/api/me/data-export', { method: 'POST', cookie: dl });
if (exDL.status === 200) {
    const ids = new Set(); JSON.stringify(exDL.data, (k, v) => { if (/^(userId|user_id|learnerId)$/.test(k) && typeof v === 'number') ids.add(v); return v; });
    check('demo-learner export only own userId values', [...ids].every((v) => v === 38), [...ids].join(','));
    check('demo-learner export no hash/token/secret keys', ![...sensitiveKeys(exDL.data)].some((k) => /password|hash|token|secret/i.test(k)), [...sensitiveKeys(exDL.data)].join(','));
} else note('demo-learner export', `${exDL.status} ${errCode(exDL)}`);

// ---------------------------------------------------------------- close account + reopen
const closeWrong = await req('/api/me/close-account', { method: 'POST', cookie: c1, body: { password: QA_WRONG_PASSWORD } });
check('close-account wrong pw -> 400 WRONG_PASSWORD', closeWrong.status === 400 && errCode(closeWrong) === 'WRONG_PASSWORD', `${closeWrong.status} ${errCode(closeWrong)}`);
const closeConfirmOnly = await req('/api/me/close-account', { method: 'POST', cookie: c1, body: { confirmText: 'ปิดบัญชี' } });
check('password account cannot close with confirmText only', closeConfirmOnly.status === 400, `${closeConfirmOnly.status} ${errCode(closeConfirmOnly)}`);
const c2 = (await login(rowA.username, PW3)).cookie;
const close = await req('/api/me/close-account', { method: 'POST', cookie: c1, body: { password: PW3 } });
check('close-account -> 200', close.status === 200, `${close.status} ${errCode(close)}`);
const meC2 = await req('/api/auth/me', { cookie: c2 });
check('other session dead after close', meC2.status === 401 || !meC2.data?.user, `${meC2.status}`);
const lc = await login(rowA.username, PW3);
check('login after close -> 403 ACCOUNT_CLOSED', lc.status === 403 && errCode(lc) === 'ACCOUNT_CLOSED', `${lc.status} ${errCode(lc)}`);
const fpClosed = await req('/api/auth/forgot-password', { method: 'POST', headers: xh(), body: { email: emailA } });
note('forgot-password for closed account', `${fpClosed.status}`);
const admin = await session('demo-admin');
const learnerReopen = await req(`/api/admin/users/${rowA.id}/reopen`, { method: 'POST', cookie: dl });
check('learner cannot reopen', learnerReopen.status === 401 || learnerReopen.status === 403, `${learnerReopen.status}`);
const instr = await session('demo-instructor');
const instrReopen = await req(`/api/admin/users/${rowA.id}/reopen`, { method: 'POST', cookie: instr });
check('instructor cannot reopen', instrReopen.status === 401 || instrReopen.status === 403, `${instrReopen.status}`);
const reopen = await req(`/api/admin/users/${rowA.id}/reopen`, { method: 'POST', cookie: admin });
check('admin reopen -> 200', reopen.status === 200, `${reopen.status} ${errCode(reopen)}`);
const reopen2 = await req(`/api/admin/users/${rowA.id}/reopen`, { method: 'POST', cookie: admin });
check('reopen active account -> 409 NOT_REOPENABLE', reopen2.status === 409, `${reopen2.status} ${errCode(reopen2)}`);
for (const id of ['0', '-1', 'abc', '1.5', '99999999']) {
    const r = await req(`/api/admin/users/${id}/reopen`, { method: 'POST', cookie: admin });
    check(`reopen bad id ${id} -> 400/404`, r.status === 400 || r.status === 404, `${r.status} ${errCode(r)}`);
}
const lr = await login(rowA.username, PW3);
check('login after reopen', !!lr.cookie, `${lr.status} ${errCode(lr)}`);
const reopenTrashed = await req('/api/admin/users/143/reopen', { method: 'POST', cookie: admin });
check('reopen a trashed user is refused (must use restore)', reopenTrashed.status === 409 || reopenTrashed.status === 404, `${reopenTrashed.status} ${errCode(reopenTrashed)}`);

// ---------------------------------------------------------------- admin trash / purge
const adminRow = await withDb(async (c) => (await c.query("SELECT id FROM users WHERE username='demo-admin'"))[0]);
const delSelf = await req(`/api/admin/users/${adminRow.id}`, { method: 'DELETE', cookie: admin });
check('admin delete self -> 400 CANNOT_DELETE_SELF', delSelf.status === 400 && errCode(delSelf) === 'CANNOT_DELETE_SELF', `${delSelf.status} ${errCode(delSelf)}`);
const delDemo = await req('/api/admin/users/39', { method: 'DELETE', cookie: admin });
check('admin delete demo user -> 400 DEMO_PROTECTED', delDemo.status === 400 && errCode(delDemo) === 'DEMO_PROTECTED', `${delDemo.status} ${errCode(delDemo)}`);
// Guard missing -> put the seeded user straight back (restore keeps all its data).
if (delDemo.status === 200) { const rb = await req('/api/admin/users/39/restore', { method: 'POST', cookie: admin }); note('restored demo-learner-2 after unguarded delete', `${rb.status}`); }
const delInstr = await req(`/api/admin/users/${rowA.id}`, { method: 'DELETE', cookie: instr });
check('instructor cannot delete users', delInstr.status === 401 || delInstr.status === 403, `${delInstr.status}`);
const delA = await req(`/api/admin/users/${rowA.id}`, { method: 'DELETE', cookie: admin });
check('admin trashes throwaway A -> 200', delA.status === 200 && !!delA.data?.deletedAt, `${delA.status} ${errCode(delA)}`);
const meLr = await req('/api/auth/me', { cookie: lr.cookie });
check('trashed user session invalid', meLr.status === 401 || !meLr.data?.user, `${meLr.status}`);
const delA2 = await req(`/api/admin/users/${rowA.id}`, { method: 'DELETE', cookie: admin });
note('delete already-trashed', `${delA2.status} ${errCode(delA2)}`);
const trash = await req('/api/admin/users/trash?page=1&pageSize=100', { cookie: admin });
check('trash lists A with daysLeft', trash.status === 200 && (trash.data?.items || []).some((i) => i.id === rowA.id && i.daysLeft >= 29), `${trash.status} total=${trash.data?.total}`);
for (const q of ['page=0', 'pageSize=101', 'page=abc', 'page=1.5']) {
    const r = await req(`/api/admin/users/trash?${q}`, { cookie: admin });
    check(`trash ${q} -> 400`, r.status === 400, `${r.status} ${errCode(r)}`);
}
const trashL = await req('/api/admin/users/trash', { cookie: dl });
check('learner trash -> 401/403', trashL.status === 401 || trashL.status === 403, `${trashL.status}`);
const lt = await login(rowA.username, PW3);
check('login while trashed -> INVALID_CREDENTIALS', lt.status === 401, `${lt.status} ${errCode(lt)}`);
const restore = await req(`/api/admin/users/${rowA.id}/restore`, { method: 'POST', cookie: admin });
check('restore -> 200', restore.status === 200, `${restore.status} ${errCode(restore)}`);
const restoreExpired = await req('/api/admin/users/144/restore', { method: 'POST', cookie: admin });
check('restore 31-day user -> 409 RESTORE_EXPIRED', restoreExpired.status === 409 && errCode(restoreExpired) === 'RESTORE_EXPIRED', `${restoreExpired.status} ${errCode(restoreExpired)}`);
const restoreActive = await req('/api/admin/users/40/restore', { method: 'POST', cookie: admin });
check('restore non-trashed -> 404/409', restoreActive.status === 404 || restoreActive.status === 409, `${restoreActive.status} ${errCode(restoreActive)}`);
// purge-now on throwaway A
await req(`/api/admin/users/${rowA.id}`, { method: 'DELETE', cookie: admin });
const pnBad = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: 'wrong@example.test' } });
check('purge-now wrong confirm -> 400 INVALID_CONFIRMATION', pnBad.status === 400 && errCode(pnBad) === 'INVALID_CONFIRMATION', `${pnBad.status} ${errCode(pnBad)}`);
const pnUpper = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: emailA.toUpperCase() } });
note('purge-now uppercase email confirm', `${pnUpper.status} ${errCode(pnUpper)}`);
const pnNoBody = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: admin });
check('purge-now no body -> 400', pnNoBody.status === 400, `${pnNoBody.status} ${errCode(pnNoBody)}`);
const pnDemo = await req('/api/admin/users/143/purge-now', { method: 'POST', cookie: admin, body: { confirmText: 'x' } });
note('purge-now demo-trashed-5 with wrong confirm (guard)', `${pnDemo.status} ${errCode(pnDemo)}`);
const pnInstr = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: instr, body: { confirmText: emailA } });
check('instructor purge-now -> 401/403', pnInstr.status === 401 || pnInstr.status === 403, `${pnInstr.status}`);
if (pnUpper.status !== 200) {
    const pn = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: emailA } });
    check('purge-now exact email -> 200 purged', pn.status === 200 && pn.data?.purged === true, `${pn.status} ${errCode(pn)}`);
}
const purged = await withDb(async (c) => (await c.query('SELECT username, email, status, purged_at, password_hash IS NULL AS nohash FROM users WHERE id = ?', [rowA.id]))[0]);
check('purged row has no original email/username', purged && purged.email !== emailA && !String(purged.username).startsWith('qa-r2-a-'), `username=${String(purged?.username).slice(0, 20)} purged_at=${purged?.purged_at}`);
const pn2 = await req(`/api/admin/users/${rowA.id}/purge-now`, { method: 'POST', cookie: admin, body: { confirmText: purged?.email } });
note('purge-now twice (idempotency)', `${pn2.status} ${errCode(pn2)}`);
const restorePurged = await req(`/api/admin/users/${rowA.id}/restore`, { method: 'POST', cookie: admin });
check('restore purged user refused', restorePurged.status === 404 || restorePurged.status === 409, `${restorePurged.status} ${errCode(restorePurged)}`);
const lp = await login(purged?.username || 'x', PW3);
check('purged user cannot log in', !lp.cookie, `${lp.status}`);

// cron secret
for (const [label, headers] of [['none', {}], ['wrong bearer', { authorization: 'Bearer wrong' }], ['empty bearer', { authorization: 'Bearer ' }], ['wrong x-cron-secret', { 'x-cron-secret': 'x' }], ['array header', { 'x-cron-secret': 'a,b' }]]) {
    const r = await req('/api/cron/purge-deleted-users', { method: 'POST', headers });
    check(`cron purge ${label} -> 401/503`, r.status === 401 || r.status === 503, `${r.status} ${errCode(r)}`);
}
const cronLearner = await req('/api/cron/purge-deleted-users', { method: 'POST', cookie: admin });
check('cron purge with admin cookie only -> 401', cronLearner.status === 401 || cronLearner.status === 503, `${cronLearner.status}`);

console.log('\nCreated users:', created.join(' '));
process.exit(summary() ? 1 : 0);
