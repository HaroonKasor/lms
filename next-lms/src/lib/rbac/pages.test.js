/** @jest-environment node */
// RBAC phase 1c: every admin page maps to a module (deny by default), and
// can() + the page catalogue reproduce the page golden baseline at both layers.
import fs from 'fs';
import path from 'path';
import { ACTORS } from './golden-support';
import { listAdminPages } from './pages-support';
import { PAGE_CATALOGUE, pageEntry, predictPageGuard, predictPageProxy } from './pages';
import { MODULES } from './catalogue';

const ROLE_OF = { anonymous: null, learner: 'learner', pendingLearner: 'learner', instructorOwner: 'instructor', otherInstructor: 'instructor', admin: 'admin' };
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__', 'pages-golden.json'), 'utf8'));

test('every admin page has a catalogue entry naming a real module', () => {
    expect(listAdminPages().filter(({ page }) => !pageEntry(page)).map(({ page }) => page)).toEqual([]);
    expect(PAGE_CATALOGUE.filter((entry) => !MODULES[entry.module])).toEqual([]);
    expect(pageEntry('/admin-dashboard-other')).toBeNull();
    expect(pageEntry('/admin-dashboard/learn/course/46/rounds').module).toBe('courses');
});

test('can() reproduces the page golden baseline for the built-in roles', () => {
    const mismatches = [];
    let compared = 0;
    for (const [page, cell] of Object.entries(golden)) {
        const entry = pageEntry(page);
        for (const actor of ACTORS) {
            const role = ROLE_OF[actor];
            const proxy = predictPageProxy(entry, role);
            if (proxy !== 'skip') {
                compared += 1;
                if ((proxy === 'allow') !== (cell.proxy[actor] === 'next')) mismatches.push(`proxy ${page} ${actor}: golden ${cell.proxy[actor]}, can() ${proxy}`);
            }
            const guard = predictPageGuard(entry, role);
            if (guard !== 'skip' && cell.guard[actor] !== 'unguarded') {
                compared += 1;
                if ((guard === 'allow') !== (cell.guard[actor] === 'allow')) mismatches.push(`guard ${page} ${actor}: golden ${cell.guard[actor]}, can() ${guard}`);
            }
        }
    }
    expect(mismatches).toEqual([]);
    expect(compared).toBeGreaterThan(400);
});
