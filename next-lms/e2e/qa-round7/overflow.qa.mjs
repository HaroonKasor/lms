#!/usr/bin/env node
/*
 * QA round 7 re-check: offline demo of the login back-off table overflow
 * (src/lib/server/login-backoff.js). No server, no DB. Run from next-lms/:
 *   node e2e/qa-round7/overflow.qa.mjs
 */
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const m = await import(pathToFileURL(path.resolve('src/lib/server/login-backoff.js')).href);
m.resetLoginBackoff();
const now = Date.now();
// 1. An attacker sprays 10 000 distinct unknown names, one failure each (fills the table).
for (let i = 0; i < 10000; i += 1) m.recordLoginFailure(m.loginAccountKey(`spray-${i}`), now + i);
// 2. Six more failures on yet another unknown name: the table is full, so they go to the shared overflow bucket.
for (let i = 0; i < 6; i += 1) m.recordLoginFailure(m.loginAccountKey(`spray-extra-${i}`), now + 10000 + i);
// 3. A real account that has never failed before tries to sign in.
const victim = m.checkLoginBackoff(m.loginAccountKey('real-user', 4242), now + 10010);
const tracked = m.checkLoginBackoff(m.loginAccountKey('spray-1'), now + 10010);
console.log(JSON.stringify({ untrackedRealAccount: victim, trackedSprayName: tracked }));
// 4. How long the shared bucket can be kept locked.
for (let i = 0; i < 20; i += 1) m.recordLoginFailure(m.loginAccountKey(`spray-more-${i}`), now + 20000 + i);
console.log(JSON.stringify({ afterMoreSpray: m.checkLoginBackoff(m.loginAccountKey('another-real-user', 4343), now + 20030) }));
m.resetLoginBackoff();
