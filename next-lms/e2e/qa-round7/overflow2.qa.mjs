#!/usr/bin/env node
/*
 * QA round 7 pass 3: offline check of the LRU login back-off (src/lib/server/login-backoff.js).
 * No server, no DB. Run from next-lms/:  node e2e/qa-round7/overflow2.qa.mjs
 */
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const m = await import(pathToFileURL(path.resolve('src/lib/server/login-backoff.js')).href);
const out = {};
const t = Date.now();
const lock = (key, at, n = 8) => { for (let i = 0; i < n; i += 1) m.recordLoginFailure(key, at + i); };

// 1. victim locked, then 100 000 unknown names sprayed: victim must stay locked, a fresh real account must be allowed.
m.resetLoginBackoff();
const victim = m.loginAccountKey('victim', 1);
lock(victim, t);
const heapBefore = process.memoryUsage().heapUsed;
for (let i = 0; i < 100000; i += 1) m.recordLoginFailure(m.loginAccountKey(`spray-${i}-${'x'.repeat(200)}`), t + 10 + i / 1000);
out.sprayUnknown100k = {
    victim: m.checkLoginBackoff(victim, t + 200),
    freshRealAccount: m.checkLoginBackoff(m.loginAccountKey('fresh', 2), t + 200),
    lastSprayName: m.checkLoginBackoff(m.loginAccountKey(`spray-99999-${'x'.repeat(200)}`), t + 200),
    heapGrowthMB: Math.round((process.memoryUsage().heapUsed - heapBefore) / 1e5) / 10,
};

// 2. Unknown name back-off once the account table is full (9 999 real accounts with a failure each).
m.resetLoginBackoff();
for (let i = 0; i < 9999; i += 1) m.recordLoginFailure(m.loginAccountKey('x', 1000 + i), t);
const ghost = m.loginAccountKey('ghost');
lock(ghost, t + 1, 8);
const ghostLockedAlone = m.checkLoginBackoff(ghost, t + 20);
m.recordLoginFailure(m.loginAccountKey('other-ghost'), t + 21);
out.unknownWhenAccountsFull = { ghostLockedAlone, ghostAfterOneOtherUnknownFailure: m.checkLoginBackoff(ghost, t + 22) };

// 3. Evicting a locked victim: how many failures on OTHER distinct real accounts does it take?
m.resetLoginBackoff();
lock(victim, t, 15); // 15 failures -> 2^10 s, capped at 900 s
let n = 0;
while (!m.checkLoginBackoff(victim, t + 100).allowed && n < 20000) { n += 1; m.recordLoginFailure(m.loginAccountKey('x', 100000 + n), t + 50); }
out.evictVictimNeeds = { distinctRealAccountFailures: n, victimNow: m.checkLoginBackoff(victim, t + 100) };

// 4. Same, but the attacker only sprays unknown names (should never evict).
m.resetLoginBackoff();
lock(victim, t, 15);
for (let i = 0; i < 50000; i += 1) m.recordLoginFailure(m.loginAccountKey(`u${i}`), t + 50);
out.unknownCannotEvict = m.checkLoginBackoff(victim, t + 100);
console.log(JSON.stringify(out, null, 1));
m.resetLoginBackoff();
