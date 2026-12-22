#!/usr/bin/env node
/*
 * Phase 7 API suite runner.
 *   node e2e/phase7/run.mjs                 run every module
 *   node e2e/phase7/run.mjs auth enrolment  run some modules
 *   node e2e/phase7/run.mjs --only TC-AUTH-0023,TC-AUTH-0024
 *   node e2e/phase7/run.mjs --list          list test IDs without running
 *   node e2e/phase7/run.mjs --sweep         remove qa-p7 users / QA-P7 courses left by a crashed run
 *   --keep  keep fixtures (no cleanup)      --quiet  only print FAIL lines and the summary
 * Run from next-lms/. Prints PASS/FAIL per TC id and exits 1 on any failure.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.resolve(HERE, '..', '..'));
const { RUN, BASE } = await import('./lib/core.mjs');
const { cleanup, sweepLeftovers } = await import('./lib/fixtures.mjs');

export const MODULE_ORDER = ['auth', 'enrolment', 'learner', 'certificates', 'security', 'catalogue', 'public', 'media', 'quizzes', 'questionnaire',
    'books', 'lesson-packages', 'profile', 'admin-courses', 'admin-users', 'media-admin', 'reports', 'templates', 'help', 'legacy'];

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1] || '').split(',').filter(Boolean)) : null;
const wanted = args.filter((a) => !a.startsWith('--') && !(onlyArg && !onlyArg.includes('=') && a === args[args.indexOf(onlyArg) + 1]));
const available = fs.readdirSync(path.join(HERE, 'modules')).filter((f) => f.endsWith('.mjs')).map((f) => f.replace(/\.mjs$/, ''));
const modules = (wanted.length ? wanted : MODULE_ORDER.filter((m) => available.includes(m)).concat(available.filter((m) => !MODULE_ORDER.includes(m))));
for (const m of modules) if (!available.includes(m)) { console.error(`unknown module: ${m} (have: ${available.join(', ')})`); process.exit(2); }

export async function loadModule(name) { return (await import(pathToFileURL(path.join(HERE, 'modules', `${name}.mjs`)).href)).default; }

if (flag('--sweep')) {
    const n = await sweepLeftovers();
    console.log(`sweeping ${n.users} qa-p7 users and ${n.courses} QA-P7 courses`);
    const left = await cleanup({ log: (x) => console.log(`WARN ${x}`) });
    console.log(left.length ? `${left.length} leftovers` : 'clean');
    process.exit(left.length ? 1 : 0);
}
if (flag('--list')) {
    for (const m of modules) { const mod = await loadModule(m); for (const tc of mod.tests) console.log(`${tc.id}\t${m}\t${tc.title}`); }
    process.exit(0);
}

const quiet = flag('--quiet');
const results = [];
console.log(`phase7 run ${RUN} against ${BASE}`);
const started = Date.now();
for (const m of modules) {
    const mod = await loadModule(m);
    const tests = mod.tests.filter((tc) => !only || only.has(tc.id));
    if (!tests.length) continue;
    console.log(`\n## ${m} (${tests.length})`);
    const ctx = { module: m, s: {} };
    let setupError = null;
    if (mod.setup) { try { ctx.s = (await mod.setup(ctx)) || {}; } catch (e) { setupError = e; } }
    for (const tc of tests) {
        const t0 = Date.now();
        let status = 'PASS'; let detail = '';
        if (setupError) { status = 'FAIL'; detail = `setup failed: ${setupError.message}`; }
        else {
            try { await tc.run(ctx); } catch (e) { status = 'FAIL'; detail = e?.message || String(e); }
        }
        const bug = tc.meta?.bug ? ` [${tc.meta.bug}]` : '';
        results.push({ id: tc.id, module: m, title: tc.title, status, detail, bug: tc.meta?.bug || null, ms: Date.now() - t0 });
        if (!quiet || status !== 'PASS') console.log(`${status} ${tc.id} ${tc.title}${status === 'FAIL' ? `${bug} :: ${detail.slice(0, 400)}` : ''}`);
    }
    if (mod.teardown) { try { await mod.teardown(ctx); } catch (e) { console.log(`WARN ${m} teardown: ${e.message}`); } }
    if (!flag('--keep')) { try { await cleanup({ log: (x) => console.log(`WARN ${m} ${x}`) }); } catch (e) { console.log(`WARN ${m} cleanup failed: ${e.message} (run --sweep)`); } }
}

const fail = results.filter((r) => r.status === 'FAIL');
const byModule = {};
for (const r of results) { byModule[r.module] ??= { pass: 0, fail: 0 }; byModule[r.module][r.status === 'PASS' ? 'pass' : 'fail'] += 1; }
console.log('\n== summary');
for (const [m, c] of Object.entries(byModule)) console.log(`${m.padEnd(16)} ${String(c.pass).padStart(4)} pass ${String(c.fail).padStart(4)} fail`);
console.log(`TOTAL ${results.length - fail.length} PASS, ${fail.length} FAIL in ${Math.round((Date.now() - started) / 1000)}s (run ${RUN})`);
for (const f of fail) console.log(`  FAIL ${f.id}${f.bug ? ` [${f.bug}]` : ''} :: ${f.detail.slice(0, 200)}`);
fs.writeFileSync(path.join(os.tmpdir(), `gsu-phase7-last-run${only || wanted.length ? '-partial' : ''}.json`), JSON.stringify({ run: RUN, at: new Date().toISOString(), results }, null, 1));
process.exit(fail.length ? 1 : 0);
