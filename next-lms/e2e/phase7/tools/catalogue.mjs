#!/usr/bin/env node
/*
 * Catalogue tooling for docs/testing/cases/*.md (run from next-lms/).
 *   node e2e/phase7/tools/catalogue.mjs dump <case-file> [type-regex]   compact view of rows
 *   node e2e/phase7/tools/catalogue.mjs permgen <case-file>             perm()/pageGate() lines from permission rows
 *   node e2e/phase7/tools/catalogue.mjs sync                            rewrite rows from the phase7 module registry,
 *                                                                       regenerate test-cases.md counts and coverage-gaps.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
process.chdir(ROOT);
const CASES = path.join(ROOT, 'docs', 'testing', 'cases');
const COLS = ['id', 'title', 'priority', 'role', 'pre', 'steps', 'data', 'expected', 'type', 'auto'];
const EOL = '\r\n';

export function parseFile(file) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const rows = [];
    lines.forEach((line, i) => {
        if (!/^\| TC-/.test(line)) return;
        const cells = line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
        const row = {}; COLS.forEach((k, j) => { row[k] = cells[j] ?? ''; });
        row.line = i; rows.push(row);
    });
    return { text, lines, rows };
}
const ROLE_ACTOR = { Anonymous: 'anonymous', Learner: 'learner', 'Pending learner': 'pendingLearner', 'Other instructor': 'otherInstructor', 'Instructor owner': 'instructorOwner', Admin: 'admin' };
const GOLDEN = JSON.parse(fs.readFileSync('src/lib/rbac/__fixtures__/golden.json', 'utf8'));
const PAGES = JSON.parse(fs.readFileSync('src/lib/rbac/__fixtures__/pages-golden.json', 'utf8'));

const cmd = process.argv[2];
if (cmd === 'dump') {
    const { rows } = parseFile(path.join(CASES, process.argv[3]));
    const re = process.argv[4] ? new RegExp(process.argv[4]) : null;
    for (const r of rows) if (!re || re.test(r.type) || re.test(r.title)) console.log(`${r.id} | ${r.type} | ${r.role} | ${r.title} | ${r.expected.slice(0, 110)} | ${r.auto === 'GAP' ? 'GAP' : 'MAPPED'}`);
} else if (cmd === 'permgen') {
    const { rows } = parseFile(path.join(CASES, process.argv[3]));
    for (const r of rows) {
        if (!/permission/.test(r.type)) continue;
        const actor = ROLE_ACTOR[r.role];
        let m = r.title.match(/^(GET|POST|PUT|PATCH|DELETE) (\S+) denies/);
        if (m) {
            const g = GOLDEN[m[2]]?.[m[1]];
            const p = g?.proxy?.[actor]; const h = g?.handler?.[actor];
            const denied = (p && p !== 'next') || /^\d{3}$/.test(String(h));
            console.log(`${denied ? '' : '// NOT-GATE '}perm('${r.id}', '${m[1]}', '${m[2]}', '${actor}'),${r.auto !== 'GAP' ? ` // mapped: ${r.auto.slice(0, 60)}` : ''}${denied ? '' : ` // golden proxy=${p} handler=${h}`}`);
            continue;
        }
        m = r.title.match(/^Page (\S+) denies/);
        if (m) {
            const p = PAGES[m[1]]?.proxy?.[actor];
            console.log(`${p && p.startsWith('redirect') ? '' : `// NOT-ADMIN-PAGE(${p}) `}pageGate('${r.id}', '${m[1]}', '${actor}'),`);
            continue;
        }
        console.log(`// OTHER ${r.id} ${r.title}`);
    }
} else if (cmd === 'gen') {
    const { rows } = parseFile(path.join(CASES, process.argv[3]));
    for (const r of rows) {
        const actor = ROLE_ACTOR[r.role] || 'admin';
        let m = r.title.match(/^(GET|POST|PUT|PATCH|DELETE) (\S+) (denies|succeeds for|reports missing resource|rejects malformed input|rate-limits)(.*)$/);
        const mapped = r.auto !== 'GAP' ? ` // MAPPED: ${r.auto.slice(0, 70)}` : '';
        if (m) {
            const [, method, route, verb] = m;
            if (verb === 'denies') {
                const g = GOLDEN[route]?.[method]; const p = g?.proxy?.[actor]; const h = g?.handler?.[actor];
                const denied = (p && p !== 'next') || /^\d{3}$/.test(String(h));
                console.log(`${denied ? '' : `// NOT-GATE(${p}/${h}) `}perm('${r.id}', '${method}', '${route}', '${actor}'),${mapped}`);
            } else if (verb === 'reports missing resource') console.log(`missing('${r.id}', '${method}', '${route}', '${actor}'),${mapped}`);
            else if (verb === 'succeeds for' && method === 'GET') console.log(`${/\[/.test(route) ? '// NEEDS-ID ' : ''}getOk('${r.id}', '${route}', '${actor}'),${mapped}`);
            else console.log(`// TODO ${r.id} ${r.title} [${r.role}]${mapped}`);
            continue;
        }
        m = r.title.match(/^Page (\S+) (denies|renders primary view for|handles missing target)/);
        if (m) {
            const [, page, verb] = m;
            if (verb === 'denies') console.log(`pageGate('${r.id}', '${page}', '${actor}'),${mapped}`);
            else if (verb === 'handles missing target') console.log(`// PAGE-MISSING pageRenders('${r.id}', '${page.replace(/\[[^\]]+\]/g, '999999999')}', '${actor}', { status: 404, title: 'Page ${page} handles missing target' }),${mapped}`);
            else console.log(`${/\[/.test(page) ? '// NEEDS-ID ' : ''}pageRenders('${r.id}', '${page}', '${actor}'),${mapped}`);
            continue;
        }
        console.log(`// TODO ${r.id} ${r.title} [${r.role}] :: ${r.expected.slice(0, 80)}${mapped}`);
    }
} else if (cmd === 'sync') {
    await sync();
} else {
    console.log('usage: dump <file> [re] | permgen <file> | sync');
}

const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

async function loadRegistry() {
    const dir = path.join(ROOT, 'e2e', 'phase7', 'modules');
    const reg = new Map(); const deleted = new Map();
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mjs'))) {
        const mod = (await import(pathToFileURL(path.join(dir, f)).href)).default;
        for (const tc of mod.tests) {
            if (reg.has(tc.id)) throw new Error(`duplicate test id ${tc.id} in ${f}`);
            reg.set(tc.id, { ...tc, file: `e2e/phase7/modules/${f}`, catalogue: mod.catalogue });
        }
        for (const [id, reason] of Object.entries(mod.deleted || {})) deleted.set(id, { reason, file: f });
        for (const [id, ref] of Object.entries(mod.mappedElsewhere || {})) reg.set(id, { id, external: ref, catalogue: mod.catalogue });
        for (const [id, why] of Object.entries(mod.gaps || {})) reg.set(id, { id, external: `GAP — ${why}`, catalogue: mod.catalogue });
    }
    return { reg, deleted };
}

async function sync() {
    const { reg, deleted } = await loadRegistry();
    const files = fs.readdirSync(CASES).filter((f) => f.endsWith('.md')).sort();
    const summary = [];
    const seen = new Set();
    for (const f of files) {
        const full = path.join(CASES, f);
        const { lines, rows } = parseFile(full);
        const out = [];
        const removed = [];
        const rowById = new Map(rows.map((r) => [r.id, r]));
        let gap = 0; let total = 0;
        const gapIds = [];
        const hdr = lines.findIndex((l) => l.startsWith('| ID |'));
        const head = lines.slice(0, hdr >= 0 ? hdr : lines.length).filter((l, i, a) => !(l === '' && a[i - 1] === ''));
        while (head.length && head[head.length - 1] === '') head.pop();
        const tableRows = [];
        const render = (row) => `| ${COLS.map((k) => esc(row[k])).join(' | ')} |`;
        for (const r of rows) {
            seen.add(r.id);
            if (deleted.has(r.id)) { removed.push(`| ${r.id} | ${esc(r.title)} | ${esc(deleted.get(r.id).reason)} |`); continue; }
            const tc = reg.get(r.id);
            const row = { ...r };
            if (tc?.external) row.auto = tc.external;
            else if (tc) {
                const m = tc.meta || {};
                row.title = tc.title;
                if (m.priority) row.priority = m.priority;
                if (m.role) row.role = m.role;
                if (m.pre) row.pre = m.pre;
                if (m.steps) row.steps = m.steps;
                if (m.data) row.data = m.data;
                if (m.expected) row.expected = m.expected;
                if (m.type) row.type = m.type;
                row.auto = `${tc.file} › ${tc.id}${m.bug ? ` (fails: ${m.bug})` : ''}`;
            }
            if (/^GAP/.test(row.auto)) { gap += 1; gapIds.push(row.auto === 'GAP' ? row.id : `${row.id} (${row.auto.replace(/^GAP — /, '')})`); }
            total += 1;
            tableRows.push(render(row));
        }
        // New phase7 tests that belong to this catalogue file but have no row yet.
        for (const tc of reg.values()) {
            if (tc.external || tc.catalogue !== f || rowById.has(tc.id)) continue;
            const m = tc.meta || {};
            tableRows.push(render({ id: tc.id, title: tc.title, priority: m.priority || 'P2', role: m.role || '', pre: m.pre || 'Phase 7 fixture', steps: m.steps || 'See test', data: m.data || `qa-p7 run fixtures`, expected: m.expected || '', type: m.type || 'positive', auto: `${tc.file} › ${tc.id}${m.bug ? ` (fails: ${m.bug})` : ''}` }));
            total += 1;
        }
        out.push(...head, '', `| ${['ID', 'Title', 'Priority', 'Role', 'Preconditions', 'Steps', 'Test data', 'Expected result', 'Type', 'Automated by'].join(' | ')} |`, `| ${COLS.map(() => '---').join(' | ')} |`, ...tableRows);
        const prevRemoved = extractRemoved(lines);
        const allRemoved = [...prevRemoved.filter((l) => !removed.some((x) => x.split('|')[1].trim() === l.split('|')[1].trim())), ...removed];
        if (allRemoved.length) out.push('', '## Removed rows (not applicable)', '', '| ID | Original title | Reason |', '| --- | --- | --- |', ...allRemoved);
        fs.writeFileSync(full, out.join(EOL) + EOL);
        summary.push({ file: f, total, gap, gapIds, removed: allRemoved.length });
    }
    writeIndex(summary);
    writeGaps(summary);
    const orphans = [...reg.values()].filter((tc) => !tc.external && !tc.catalogue).map((tc) => tc.id);
    if (orphans.length) console.log(`tests without catalogue file: ${orphans.join(', ')}`);
    for (const s of summary) console.log(`${s.file.padEnd(22)} rows ${String(s.total).padStart(4)}  gap ${String(s.gap).padStart(4)}  removed ${s.removed}`);
}

function extractRemoved(lines) {
    const i = lines.findIndex((l) => l.startsWith('## Removed rows'));
    if (i < 0) return [];
    return lines.slice(i).filter((l) => /^\| TC-/.test(l));
}

const NAMES = { 'admin-courses.md': 'Admin courses', 'admin-users.md': 'Admin users', 'authentication.md': 'Authentication', 'books.md': 'Books', 'catalogue.md': 'Catalogue', 'certificates.md': 'Certificates', 'enrolment.md': 'Enrolment', 'help.md': 'Help', 'learner.md': 'Learner', 'legacy.md': 'Legacy', 'lesson-packages.md': 'Lesson packages', 'media-admin.md': 'Media admin', 'media.md': 'Media', 'profile.md': 'Profile', 'public.md': 'Public', 'questionnaire.md': 'Questionnaire', 'quizzes.md': 'Quizzes', 'reports.md': 'Reports', 'security.md': 'Security', 'templates.md': 'Templates' };

function writeIndex(summary) {
    const file = path.join(ROOT, 'docs', 'testing', 'test-cases.md');
    const text = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const start = text.findIndex((l) => l.startsWith('| Module | Atomic cases'));
    let end = start; while (end < text.length && text[end].startsWith('|')) end += 1;
    const tot = summary.reduce((a, s) => ({ total: a.total + s.total, gap: a.gap + s.gap, removed: a.removed + s.removed }), { total: 0, gap: 0, removed: 0 });
    const table = ['| Module | Atomic cases | GAP rows | Removed (n/a) |', '| --- | ---: | ---: | ---: |',
        ...summary.map((s) => `| [${NAMES[s.file] || s.file}](cases/${s.file}) | ${s.total} | ${s.gap} | ${s.removed} |`),
        `| **Total** | **${tot.total}** | **${tot.gap}** | **${tot.removed}** |`];
    text.splice(start, end - start, ...table);
    const out = text.join(EOL)
        .replace(/\| Atomic catalogue cases \| \d+ \|/, `| Atomic catalogue cases | ${tot.total} |`)
        .replace(/\| Outstanding automation gaps \| \d+ \|/, `| Outstanding automation gaps | ${tot.gap} |`);
    fs.writeFileSync(file, out.endsWith(EOL) ? out : out + EOL);
}

function writeGaps(summary) {
    const file = path.join(ROOT, 'docs', 'testing', 'coverage-gaps.md');
    const lines = ['# GoSkillUp coverage gaps — atomic catalogue', '',
        'Generated by `node e2e/phase7/tools/catalogue.mjs sync` from catalogue rows whose **Automated by** cell is exactly `GAP`.',
        'Every other row names its executable test: a Phase 7 live test (`e2e/phase7/modules/<module>.mjs › TC-…`, run with `node e2e/phase7/run.mjs <module>`),',
        'a Jest test, or the RBAC golden matrix. Rows that do not apply are listed under "Removed rows" in each case file with a reason.', '',
        '| Module | Rows | GAP rows | Removed (n/a) | Remaining GAP IDs |', '| --- | ---: | ---: | ---: | --- |',
        ...summary.map((s) => `| ${NAMES[s.file] || s.file} | ${s.total} | ${s.gap} | ${s.removed} | ${s.gapIds.join(', ') || '—'} |`), ''];
    const tot = summary.reduce((a, s) => a + s.gap, 0);
    lines.push(`Total GAP rows: **${tot}**.`, '');
    fs.writeFileSync(file, lines.join(EOL));
}
