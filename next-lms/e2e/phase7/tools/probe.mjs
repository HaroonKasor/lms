#!/usr/bin/env node
/*
 * Ad-hoc probe used while writing Phase 7 tests (run from next-lms/):
 *   node e2e/phase7/tools/probe.mjs <demo-user|anon> <METHOD> <path> [json-body] [maxChars]
 * Prints status, error code and the start of the body. Never prints cookies.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));
const { req, session, errCode } = await import('../lib/core.mjs');
const [who, method = 'GET', p = '/', body, max = '1200'] = process.argv.slice(2);
const cookie = who && who !== 'anon' ? await session(who) : undefined;
const r = await req(p, { method, cookie, body: body ? JSON.parse(body) : undefined });
console.log(r.status, errCode(r) ?? '', r.headers.get('content-type') || '', r.headers.get('location') || '');
console.log(r.text.slice(0, Number(max)));
