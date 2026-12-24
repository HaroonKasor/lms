/*
 * QA round 9 / A: re-check of round 8 F1 (back-off oracle, incl. timing), F2
 * (unknown-name CPU burst), per-network failed-login limit with refunds, the
 * password-check queue, a 30-learner valid burst from one network, F3 clamp.
 */
import { req, rec, saveResults, mkUser, mkUserLoggedIn, mkCourse, mkMediaCourse, enrol, login, sql, ex, RUN, PW, pct } from './lib.mjs';

const W = 'Wrong-pass-123';
const code = (r) => r.data?.error?.code;
const tally = (rs) => rs.reduce((m, r) => { const k = `${r.status}:${code(r) || ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
const zw = (s) => `${s.slice(0, 5)}​${s.slice(5)}`;

/* F1 answer oracle */
async function burn(name) { for (let i = 0; i < 5; i += 1) await login(name, W); }
const u = await mkUser('enum');
await burn(u.username);
const real = await login(zw(u.username), W);
const ghostName = `qa-r9-${RUN}-ghostenum`;
await burn(ghostName);
const ghost = await login(zw(ghostName), W);
rec('A-01', 'F1: existing vs unknown after 5 fails + zero-width variant', `${real.status}/${ghost.status}`, real.status === 401 && ghost.status === 401 && code(real) === code(ghost) && real.text === ghost.text, `existing ${real.status} ${code(real)}; unknown ${ghost.status} ${code(ghost)}; same body=${real.text === ghost.text}`);
const u2 = await mkUser('enm2');
await burn(u2.username);
const re = await login(u2.email, W);
await burn(`qa-r9-${RUN}-ghost2`);
const ge = await login(`qa-r9-${RUN}-ghost2@example.test`, W);
rec('A-02', 'F1: username->email linkage', `${re.status}/${ge.status}`, re.status === 401 && ge.status === 401 && re.text === ge.text, `existing ${re.status} ${code(re)}; unknown ${ge.status} ${code(ge)}`);
const right = await login(u2.username, PW);
rec('A-03', 'blocked account, correct password -> generic 401 (no cookie, no 429)', right, right.status === 401 && !right.cookie && code(right) === 'INVALID_CREDENTIALS', ex(right, 120));

/* F1 timing: blocked existing vs unblocked existing vs unknown, medians over 20 */
const blocked = []; const fresh = [];
for (let i = 0; i < 20; i += 1) { const b = await mkUser('tb'); await burn(b.username); blocked.push(b); fresh.push(await mkUser('tf')); }
const tb = []; const tf = []; const tu = []; const tbv = [];
await login(`qa-r9-${RUN}-warm`, W);
for (let i = 0; i < 20; i += 1) {
    const a = await login(blocked[i].username, W); if (a.status === 401) tb.push(a.ms);
    const v = await login(zw(blocked[i].username), W); if (v.status === 401) tbv.push(v.ms);
    const f = await login(fresh[i].username, W); if (f.status === 401) tf.push(f.ms);
    const g = await login(`qa-r9-${RUN}-nobody${i}`, W); if (g.status === 401) tu.push(g.ms);
}
const m = (a) => pct(a, 0.5);
const spread = Math.max(m(tb), m(tf), m(tu), m(tbv)) - Math.min(m(tb), m(tf), m(tu), m(tbv));
rec('A-04', 'F1 timing: medians blocked / blocked-variant / unblocked / unknown', Math.round(spread), tb.length === 20 && tf.length === 20 && tu.length === 20 && tbv.length === 20 && spread < Math.max(15, 0.2 * m(tf)),
    `blocked ${m(tb).toFixed(1)} (p90 ${pct(tb, 0.9).toFixed(1)}); blocked-variant ${m(tbv).toFixed(1)}; unblocked ${m(tf).toFixed(1)} (p90 ${pct(tf, 0.9).toFixed(1)}); unknown ${m(tu).toFixed(1)} (p90 ${pct(tu, 0.9).toFixed(1)}) ms`);

/* F2: 40 concurrent unknown names on distinct networks vs /api/health */
const base = []; for (let i = 0; i < 5; i += 1) base.push((await req('/api/health')).ms);
const t0 = performance.now();
const burst = Promise.all(Array.from({ length: 40 }, (_, i) => login(`qa-r9-${RUN}-dos-${i}`, W)));
const during = [];
for (let i = 0; i < 6; i += 1) { await new Promise((ok) => setTimeout(ok, 150)); during.push((await req('/api/health')).ms); }
let rs = await burst;
rec('A-05', 'F2: 40 concurrent unknown-name logins vs /api/health', Math.round(Math.max(...during)), Math.max(...during) < 1000 && !rs.some((r) => r.status >= 500),
    `statuses=${JSON.stringify(tally(rs))} wall=${Math.round(performance.now() - t0)}ms login p50=${Math.round(pct(rs.map((r) => r.ms), 0.5))}; health base=${base.map(Math.round).join(',')} during=${during.map(Math.round).join(',')}`);

/* F2b: queue overflow (> 8 in flight + 128 waiting) from many networks: coded 429, no 5xx */
const t1 = performance.now();
const during2 = [];
const big = Promise.all(Array.from({ length: 160 }, (_, i) => login(`qa-r9-${RUN}-q${i}`, W, { xff: `203.0.113.${100 + (i % 90)}` })));
for (let i = 0; i < 6; i += 1) { await new Promise((ok) => setTimeout(ok, 200)); during2.push((await req('/api/health')).ms); }
rs = await big;
const t2 = tally(rs);
const q429 = rs.filter((r) => r.status === 429);
rec('A-06', '160 concurrent unknown-name logins: queue caps, coded Thai 429, no 5xx', JSON.stringify(t2), !rs.some((r) => r.status >= 500) && q429.every((r) => code(r) === 'RATE_LIMITED' && /[฀-๿]/.test(r.data?.error?.message || '') && r.headers.get('retry-after')),
    `wall=${Math.round(performance.now() - t1)}ms health during=${during2.map(Math.round).join(',')} sample429=${ex(q429[0], 140)}`);

/* per-network limit: 30 failed/min from one network, refunds on valid credentials */
const NET = '203.0.113.199';
const victims = []; for (let i = 0; i < 8; i += 1) victims.push(await mkUser('net'));
const seq = [];
for (let i = 0; i < 32; i += 1) seq.push(await login(`qa-r9-${RUN}-net-${i}`, W, { xff: NET }));
const first30 = tally(seq.slice(0, 30)); const after = seq.slice(30);
rec('A-07', '32 failed logins from one network: 30 allowed then coded 429', JSON.stringify(tally(after)), Object.keys(first30).join() === '401:INVALID_CREDENTIALS' && after.every((r) => r.status === 429 && code(r) === 'RATE_LIMITED'), `first30=${JSON.stringify(first30)} after=${after.map((r) => `${r.status}:${code(r)}`).join(',')} retry-after=${after[0]?.headers.get('retry-after')} msg=${after[0]?.data?.error?.message}`);
const okAfter = await login(victims[0].username, PW, { xff: NET });
rec('A-08', 'valid credentials from the exhausted network (limit counts before the password check)', okAfter, okAfter.status === 429 || okAfter.status === 200, `status ${okAfter.status} ${code(okAfter) || ''}`);
// Refund: valid logins do not consume the per-network budget.
const NET2 = '203.0.113.198';
for (let i = 0; i < 8; i += 1) await login(victims[i].username, PW, { xff: NET2 });
const seq2 = [];
for (let i = 0; i < 31; i += 1) seq2.push(await login(`qa-r9-${RUN}-net2-${i}`, W, { xff: NET2 }));
rec('A-09', '8 valid logins then 31 failed from one network: refunds keep 30 failed allowed', JSON.stringify(tally(seq2)), tally(seq2.slice(0, 30))['401:INVALID_CREDENTIALS'] === 30 && seq2[30].status === 429, JSON.stringify(tally(seq2)));

/* 30 learners, one network, valid logins, concurrently */
const NET3 = '203.0.113.197';
const learners = []; for (let i = 0; i < 30; i += 1) learners.push(await mkUser('burst'));
rs = await Promise.all(learners.map((l) => login(l.username, PW, { xff: NET3 })));
const ok = rs.filter((r) => r.status === 200 && r.cookie).length;
rec('A-10', '30 learners log in at once from one network', ok, ok === 30, `${JSON.stringify(tally(rs))} p50=${Math.round(pct(rs.map((r) => r.ms), 0.5))}ms max=${Math.round(Math.max(...rs.map((r) => r.ms)))}ms`);
// The session cookies work.
const me = await Promise.all(rs.slice(0, 5).map((r) => req('/api/auth/me', { cookie: r.cookie })));
rec('A-11', 'their sessions work (/api/auth/me)', me.map((x) => x.status).join(','), me.every((x) => x.status === 200), '');
// Then 30 more valid logins (same accounts) — refunds keep the network open.
rs = await Promise.all(learners.map((l) => login(l.username, PW, { xff: NET3 })));
rec('A-12', 'a second wave of 30 valid logins from the same network', rs.filter((r) => r.status === 200).length, rs.every((r) => r.status === 200), JSON.stringify(tally(rs)));

/* F3: media progress position clamp */
const own = await mkUserLoggedIn('own', { roles: ['INSTRUCTOR'] });
const l = await mkUserLoggedIn('lp');
const mc = await mkMediaCourse({ createdBy: own.id, items: 2 });
const c = await mkCourse({ createdBy: own.id, mediaCourseId: mc.id });
await enrol(l.id, c);
for (const [id, pos] of [['A-13', 2147483647], ['A-14', 2147483648], ['A-15', 1e308]]) {
    const r = await req('/api/media/progress', { cookie: l.cookie, method: 'POST', body: { mediaCourseId: mc.id, mediaItemId: mc.itemIds[0], position: pos, watchedDelta: 1 } });
    const row = (await sql('SELECT max_position_sec m, watched_seconds w, completed c FROM media_progress WHERE user_id=? AND media_item_id=?', [l.id, mc.itemIds[0]]))[0];
    rec(id, `F3: progress position=${pos}`, r, (r.status === 200 || r.status === 400) && (!row || Number(row.m) <= 120) && Number(row?.c || 0) === 0, `${ex(r, 140)} | row=${JSON.stringify(row)}`);
}
saveResults('a-login');
