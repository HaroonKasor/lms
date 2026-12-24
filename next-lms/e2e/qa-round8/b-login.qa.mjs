/*
 * QA round 8 / B: login back-off under concurrency, enumeration timing,
 * closed accounts, password-reset token races and back-off clearing.
 * Every account is a fresh qa-r8- user so shared demo buckets are untouched.
 */
import crypto from 'node:crypto';
import { req, rec, saveResults, mkUser, login, sql, one, ex, leaks, PW, PW2, pct, RUN } from './lib.mjs';

const WRONG = `${PW}-wrong9`;
const code = (r) => r.data?.error?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}:${code(r) || ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});

/* B1: 20 concurrent wrong passwords on one account */
const u1 = await mkUser('bo');
let rs = await Promise.all(Array.from({ length: 20 }, () => login(u1.username, WRONG)));
let t = tally(rs);
const guesses = t['401:INVALID_CREDENTIALS'] || 0;
rec('B-01', '20 parallel wrong passwords: password checks allowed', guesses, guesses <= 5 && !rs.some((r) => r.status >= 500), JSON.stringify(t));
let r = await login(u1.username, PW);
rec('B-02', 'correct password right after the burst is still refused', r, r.status === 429 && !r.cookie, `${code(r)} retry-after=${r.headers.get('retry-after')}`);
// Same account via email and different case: same bucket.
r = await login(u1.email.toUpperCase(), WRONG);
rec('B-03', 'email alias (upper case) shares the bucket', r, r.status === 429, code(r));

/* B2: reset clears the back-off and the login rate-limit buckets */
const tokenHash = (raw) => crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
async function mkToken(userId, minutes = 30) {
    const raw = crypto.randomBytes(32).toString('base64url');
    await sql('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)', [userId, tokenHash(raw), minutes, 'qa-r8']);
    return raw;
}
let raw = await mkToken(u1.id);
r = await req('/api/auth/reset-password', { method: 'POST', body: { token: raw, password: PW2, confirmPassword: PW2 } });
rec('B-04', 'reset password with a valid token', r, r.status === 200, ex(r, 100));
r = await login(u1.username, PW2);
rec('B-05', 'login with the new password right after the reset (back-off cleared)', r, r.status === 200 && Boolean(r.cookie), code(r) || 'ok');
r = await login(u1.username, PW);
rec('B-06', 'old password refused after reset', r, r.status === 401, code(r));

/* B3: one token, 10 parallel resets */
const u2 = await mkUser('rt');
const tv0 = (await one('SELECT token_version v FROM users WHERE id=?', [u2.id])).v;
raw = await mkToken(u2.id);
rs = await Promise.all(Array.from({ length: 10 }, (_, i) => req('/api/auth/reset-password', { method: 'POST', body: { token: raw, password: i % 2 ? PW2 : `${PW2}z${i}` } })));
t = tally(rs);
const tv1 = (await one('SELECT token_version v FROM users WHERE id=?', [u2.id])).v;
const used = await sql('SELECT used_at IS NOT NULL u FROM password_reset_tokens WHERE token_hash=?', [tokenHash(raw)]);
rec('B-07', '10 parallel resets with one token: exactly one wins', t['200:'] ?? 0, t['200:'] === 1 && t['400:INVALID_RESET_TOKEN'] === 9, `${JSON.stringify(t)} token_version ${tv0}->${tv1} tokenRows=${JSON.stringify(used)}`);
rec('B-08', 'SQL: token_version bumped exactly once', tv1 - tv0, tv1 - tv0 === 1, '');
r = await req('/api/auth/reset-password', { method: 'POST', body: { token: raw, password: PW2 } });
rec('B-09', 'reuse a consumed token', r, r.status === 400 && code(r) === 'INVALID_RESET_TOKEN', ex(r, 100));

/* B4: expired, malformed, odd inputs */
const u3 = await mkUser('rx');
raw = await mkToken(u3.id, -5);
r = await req('/api/auth/reset-password', { method: 'POST', body: { token: raw, password: PW2 } });
rec('B-10', 'expired token', r, r.status === 400 && code(r) === 'INVALID_RESET_TOKEN', ex(r, 100));
const bad = [
    ['B-11', 'empty token', { token: '', password: PW2 }],
    ['B-12', 'token 257 chars', { token: 'a'.repeat(257), password: PW2 }],
    ['B-13', 'token number', { token: 12345, password: PW2 }],
    ['B-14', 'token array', { token: [raw], password: PW2 }],
    ['B-15', 'token object', { token: { $ne: null }, password: PW2 }],
    ['B-16', 'token with SQL', { token: "x' OR '1'='1", password: PW2 }],
    ['B-17', 'password 10k chars', { token: 'abc', password: `a1${'b'.repeat(10000)}` }],
    ['B-18', 'password with spaces', { token: 'abc', password: 'abc 12345678' }],
    ['B-19', 'password mismatch', { token: 'abc', password: PW2, confirmPassword: `${PW2}x` }],
];
for (const [id, what, body] of bad) {
    r = await req('/api/auth/reset-password', { method: 'POST', body });
    rec(id, `reset: ${what}`, r, r.status === 400 && Boolean(code(r)) && !leaks(r), ex(r, 110));
}
r = await req('/api/auth/reset-password', { method: 'POST', raw: 'token=abc', headers: { 'content-type': 'text/plain' } });
rec('B-20', 'reset: wrong content-type', r, [400, 415].includes(r.status) && !leaks(r), ex(r, 100));
r = await req('/api/auth/reset-password', { method: 'POST', raw: JSON.stringify({ token: 'a', password: 'x'.repeat(3_000_000) }), headers: { 'content-type': 'application/json' } });
rec('B-21', 'reset: 3 MB body', r, [400, 413].includes(r.status), ex(r, 100));
r = await req('/api/auth/reset-password', { method: 'GET' });
rec('B-22', 'reset: GET', r, r.status === 405, '');
// A valid token for a closed account is burned but does not reset the password.
const u4 = await mkUser('rc', { status: 'closed' });
raw = await mkToken(u4.id);
r = await req('/api/auth/reset-password', { method: 'POST', body: { token: raw, password: PW2 } });
rec('B-23', 'reset: token of a closed account', r, r.status === 400 && code(r) === 'INVALID_RESET_TOKEN', ex(r, 100));

/* B5: login edge inputs (fresh account each where it matters) */
const u5 = await mkUser('le');
for (const [id, what, body, want] of [
    ['B-30', 'username 256 chars', { username: 'a'.repeat(256), password: WRONG }, 400],
    ['B-31', 'password 1025 chars', { username: u5.username, password: 'a'.repeat(1025) }, 400],
    ['B-32', 'password 1024 chars', { username: u5.username, password: 'a'.repeat(1024) }, 401],
    ['B-33', 'username number', { username: 123, password: WRONG }, 400],
    ['B-34', 'password object', { username: u5.username, password: { $gt: '' } }, 400],
    ['B-35', 'missing password', { username: u5.username }, 400],
]) {
    r = await req('/api/auth/login', { method: 'POST', body });
    rec(id, `login: ${what}`, r, r.status === want && !leaks(r), ex(r, 100));
}
r = await req('/api/auth/login', { method: 'POST', raw: '[1,2]', headers: { 'content-type': 'application/json' } });
rec('B-36', 'login: JSON array body', r, r.status === 400 && !leaks(r), ex(r, 100));
r = await req('/api/auth/login', { method: 'POST', raw: 'username=a&password=b', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
rec('B-37', 'login: form body', r, [400, 415].includes(r.status) && !leaks(r), ex(r, 100));
r = await req('/api/auth/login', { method: 'POST', raw: '{"username":', headers: { 'content-type': 'application/json' } });
rec('B-38', 'login: broken JSON', r, r.status === 400 && !leaks(r), ex(r, 100));
r = await req('/api/auth/login', { method: 'GET' });
rec('B-39', 'login: GET', r, r.status === 405, '');

/* B6: closed / suspended / unverified accounts */
for (const [id, status] of [['B-40', 'closed'], ['B-41', 'suspended'], ['B-42', 'inactive']]) {
    const u = await mkUser(`s${status.slice(0, 3)}`, { status });
    const wrong = await login(u.username, WRONG);
    const right = await login(u.username, PW);
    rec(id, `${status}: wrong pw generic, right pw ACCOUNT_CLOSED`, right, wrong.status === 401 && code(wrong) === 'INVALID_CREDENTIALS' && right.status === 403 && code(right) === 'ACCOUNT_CLOSED' && !right.cookie, `wrong=${wrong.status} ${code(wrong)}`);
}
const up = await mkUser('spd', { status: 'pending' });
r = await login(up.username, PW);
rec('B-43', 'pending account with right password', r, r.status === 401 && !r.cookie, code(r));
const uv = await mkUser('unv', { verified: 0 });
const uvWrong = await login(uv.username, WRONG);
r = await login(uv.username, PW);
rec('B-44', 'unverified: wrong generic, right EMAIL_NOT_VERIFIED', r, uvWrong.status === 401 && r.status === 403 && code(r) === 'EMAIL_NOT_VERIFIED' && !r.cookie, `wrong=${uvWrong.status}`);
// Closed account brute force also backs off.
const uc = await mkUser('cbf', { status: 'closed' });
rs = await Promise.all(Array.from({ length: 12 }, () => login(uc.username, WRONG)));
t = tally(rs);
rec('B-45', 'closed account: 12 parallel wrong passwords back off', t['401:INVALID_CREDENTIALS'] || 0, (t['401:INVALID_CREDENTIALS'] || 0) <= 5, JSON.stringify(t));
// Unknown name: case variants share one bucket.
const ghost = `qa-r8-${RUN}-ghost`;
rs = await Promise.all(Array.from({ length: 12 }, (_, i) => login(i % 2 ? ghost.toUpperCase() : ghost, WRONG)));
t = tally(rs);
rec('B-46', 'unknown name: 12 parallel (mixed case) back off like a real account', t['401:INVALID_CREDENTIALS'] || 0, (t['401:INVALID_CREDENTIALS'] || 0) <= 5, JSON.stringify(t));

/* B7: timing — known user (wrong pw) vs unknown user vs closed account */
const known = [];
for (let i = 0; i < 20; i += 1) known.push(await mkUser('tk'));
const closed = [];
for (let i = 0; i < 10; i += 1) closed.push(await mkUser('tc', { status: 'closed' }));
const tk = []; const tu = []; const tcl = [];
await login(`qa-r8-${RUN}-warm`, WRONG);
for (let i = 0; i < 20; i += 1) {
    const a = await login(known[i].username, WRONG); if (a.status === 401) tk.push(a.ms);
    const b = await login(`qa-r8-${RUN}-nobody${i}`, WRONG); if (b.status === 401) tu.push(b.ms);
    if (i < 10) { const c = await login(closed[i].username, WRONG); if (c.status === 401) tcl.push(c.ms); }
}
const mk = pct(tk, 0.5); const mu = pct(tu, 0.5); const mc = pct(tcl, 0.5);
const diff = Math.abs(mk - mu);
rec('B-50', 'timing: median known-wrong vs unknown', Math.round(diff), tk.length >= 18 && tu.length >= 18 && diff < Math.max(15, 0.2 * mk), `known med=${mk.toFixed(1)}ms p90=${pct(tk, 0.9).toFixed(1)} n=${tk.length}; unknown med=${mu.toFixed(1)}ms p90=${pct(tu, 0.9).toFixed(1)} n=${tu.length}; closed med=${mc.toFixed(1)}ms n=${tcl.length}`);
rec('B-51', 'timing: median closed-wrong vs unknown', Math.round(Math.abs(mc - mu)), Math.abs(mc - mu) < Math.max(15, 0.2 * mu), '');

/* B8: forgot-password returns the generic answer and issues a token only for active users */
const f1 = await req('/api/auth/forgot-password', { method: 'POST', body: { email: known[0].email } });
const f2 = await req('/api/auth/forgot-password', { method: 'POST', body: { email: `qa-r8-${RUN}-nobody@example.test` } });
const f3 = await req('/api/auth/forgot-password', { method: 'POST', body: { email: closed[0].email } });
const tok = await sql('SELECT user_id u, COUNT(*) n FROM password_reset_tokens WHERE user_id IN (?, ?) GROUP BY user_id', [known[0].id, closed[0].id]);
rec('B-52', 'forgot: same body for known/unknown/closed; token only for active', f1, f1.status === 200 && f1.text === f2.text && f2.text === f3.text && tok.length === 1 && Number(tok[0].u) === known[0].id, `tokens=${JSON.stringify(tok)}`);

/* B9: health stays fast during a login burst */
const burstUsers = known.slice(10, 20);
const healthMs = [];
const burst = Promise.all(burstUsers.flatMap((u) => [login(u.username, WRONG), login(u.username, WRONG)]));
for (let i = 0; i < 5; i += 1) { const h = await req('/api/health'); healthMs.push(h.ms); }
await burst;
rec('B-53', '/api/health during 20-request login burst', Math.round(Math.max(...healthMs)), Math.max(...healthMs) < 1500, `health ms=${healthMs.map((x) => Math.round(x)).join(',')}`);

saveResults('b-login');
