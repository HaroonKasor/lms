import { MODULES, MODULE_KEYS } from '@/lib/rbac/catalogue';
import {
    ariaChecked,
    buildCategories,
    categoryState,
    completeDraft,
    countGrants,
    diffDrafts,
    grantedCount,
    lockedDraft,
    lowers,
    maxLevel,
    normaliseCatalogue,
    rebase,
    savePayload,
    setLevel,
    signOutCount,
    toggleCategory,
} from './matrix';
import { moduleLabel, p } from './strings';

// The real catalogue, shaped like GET /api/admin/rbac/modules.
const catalogue = { levels: ['off', 'view', 'manage_own', 'manage_all'], modules: MODULE_KEYS.map((key) => ({ key, category: MODULES[key].category, levels: [...MODULES[key].levels], ownRule: MODULES[key].own })) };
const modules = normaliseCatalogue(catalogue);
const byKey = Object.fromEntries(modules.map((mod) => [mod.key, mod]));
const off = completeDraft(modules, {});

describe('catalogue and categories', () => {
    test('every catalogue module has a Thai name and lands in a display category', () => {
        for (const key of MODULE_KEYS) expect(moduleLabel(key)).not.toBe(key);
        const categories = buildCategories(modules);
        expect(categories.map((c) => c.key)).toEqual(['people', 'learning', 'content', 'testbank', 'reports', 'system']);
        expect(categories.flatMap((c) => c.modules).length).toBe(MODULE_KEYS.length);
        for (const c of categories) expect(p.category[c.key]).toBeTruthy();
        // The dashboard (category core) sits in the reports card, first (Figma R2.1).
        expect(categories.find((c) => c.key === 'reports').modules[0].key).toBe('dashboard');
    });

    test('malformed rows are dropped; an unknown category gets its own card at the end', () => {
        const list = normaliseCatalogue({ modules: [null, { key: '' }, { key: 'x', levels: ['view'] }, { key: 'zz_new', category: 'beta', levels: ['off', 'view', 'bogus'] }] });
        expect(list).toEqual([{ key: 'zz_new', category: 'beta', levels: ['off', 'view'] }]);
        expect(buildCategories(list).map((c) => c.key)).toEqual(['beta']);
    });

    test('maxLevel follows the column order, not the array order', () => {
        expect(maxLevel({ levels: ['manage_all', 'off', 'view'] })).toBe('manage_all');
        expect(maxLevel(byKey.lrs)).toBe('view');
        expect(maxLevel(byKey.dashboard)).toBe('manage_all');
    });
});

describe('tri-state category header', () => {
    const people = buildCategories(modules).find((c) => c.key === 'people').modules;

    test('off → mixed → on, and aria-checked values', () => {
        expect(categoryState(people, off)).toBe('off');
        const mixed = setLevel(off, byKey.users, 'view');
        expect(categoryState(people, mixed)).toBe('mixed');
        const on = { ...off, users: 'manage_all', groups: 'manage_all' };
        expect(categoryState(people, on)).toBe('on');
        expect(['on', 'mixed', 'off'].map(ariaChecked)).toEqual(['true', 'mixed', 'false']);
    });

    test('clicking: off or mixed → every row to its max; on → all off', () => {
        const fromMixed = toggleCategory(setLevel(off, byKey.users, 'view'), people);
        expect(fromMixed.users).toBe('manage_all');
        expect(fromMixed.groups).toBe('manage_all');
        expect(toggleCategory(fromMixed, people)).toMatchObject({ users: 'off', groups: 'off' });
        // Other categories untouched.
        expect(fromMixed.courses).toBe('off');
    });

    test('max respects modules with fewer levels (lrs: view)', () => {
        const reports = buildCategories(modules).find((c) => c.key === 'reports').modules;
        const all = toggleCategory(off, reports);
        expect(all.lrs).toBe('view');
        expect(all.dashboard).toBe('manage_all');
        expect(categoryState(reports, all)).toBe('on');
    });
});

describe('levels and the diff', () => {
    test('a level the module does not offer is refused ("—")', () => {
        expect(setLevel(off, byKey.users, 'manage_own')).toBe(off);
        expect(setLevel(off, byKey.lrs, 'manage_all')).toBe(off);
        expect(setLevel(off, byKey.courses, 'manage_own').courses).toBe('manage_own');
    });

    test('completeDraft fills every module and drops unsupported stored values', () => {
        const draft = completeDraft(modules, { users: 'manage_own', courses: 'view', ghost: 'view' });
        expect(Object.keys(draft).sort()).toEqual([...MODULE_KEYS].sort());
        expect(draft.users).toBe('off');
        expect(draft.courses).toBe('view');
        expect(draft.ghost).toBeUndefined();
    });

    test('lowering = either scope going down (server rule)', () => {
        expect(lowers('manage_all', 'view')).toBe(true);
        expect(lowers('view', 'manage_own')).toBe(true); // read all → own
        expect(lowers('manage_own', 'view')).toBe(true); // write own → none
        expect(lowers('off', 'view')).toBe(false);
        expect(lowers('view', 'manage_all')).toBe(false);
        expect(lowers('manage_all', 'off')).toBe(true);
    });

    test('diff lists changed modules in display order with the lowering flag; grantedCount counts above off', () => {
        const base = { ...off, enrolments: 'manage_all', certificates: 'manage_all', courses: 'view' };
        const draft = { ...base, enrolments: 'view', certificates: 'off', questionnaires: 'manage_own' };
        expect(diffDrafts(modules, base, draft)).toEqual([
            { key: 'enrolments', from: 'manage_all', to: 'view', lowered: true },
            { key: 'certificates', from: 'manage_all', to: 'off', lowered: true },
            { key: 'questionnaires', from: 'off', to: 'manage_own', lowered: false },
        ]);
        expect(grantedCount(modules, draft)).toBe(3);
    });

    test('ADMINISTRATOR is drawn at the highest level everywhere', () => {
        const locked = lockedDraft(modules);
        expect(locked.users).toBe('manage_all');
        expect(locked.lrs).toBe('view');
        expect(grantedCount(modules, locked)).toBe(MODULE_KEYS.length);
    });
});

describe('who is signed out (lowering confirm)', () => {
    const lowered = [{ key: 'enrolments', from: 'manage_all', to: 'view', lowered: true }];
    const raised = [{ key: 'reports', from: 'off', to: 'manage_all', lowered: false }];

    test('every member when an active group loses a scope; nobody when only raising', () => {
        expect(signOutCount({ changes: lowered, memberCount: 4, active: true })).toBe(4);
        expect(signOutCount({ changes: raised, memberCount: 4, active: true })).toBe(0);
        expect(signOutCount({ changes: [...raised, ...lowered], memberCount: 4, active: true })).toBe(4);
    });

    test('an inactive group revokes nothing; deactivating a carrying group does', () => {
        expect(signOutCount({ changes: lowered, memberCount: 4, active: false })).toBe(0);
        expect(signOutCount({ changes: [], memberCount: 7, active: true, deactivating: true, carries: true })).toBe(7);
        expect(signOutCount({ changes: [], memberCount: 7, active: true, deactivating: true, carries: false })).toBe(0);
        expect(signOutCount({ changes: lowered, memberCount: 'x', active: true })).toBe(0);
    });
});

describe('stale version (409) and the save body', () => {
    test('rebase: server state becomes the base; only my changed modules stay on top', () => {
        const base = { ...off, courses: 'view' };
        const draft = { ...base, questionnaires: 'manage_own' };
        const server = { courses: 'manage_all', reports: 'manage_all', questionnaires: 'off' };
        const next = rebase(modules, { base, draft, server });
        expect(next.base.courses).toBe('manage_all');
        expect(next.draft.courses).toBe('manage_all'); // the other person's edit is kept
        expect(next.draft.reports).toBe('manage_all');
        expect(next.draft.questionnaires).toBe('manage_own'); // mine stays
        expect(diffDrafts(modules, next.base, next.draft)).toEqual([{ key: 'questionnaires', from: 'off', to: 'manage_own', lowered: false }]);
    });

    test('full state of known modules + unknown grants unchanged + version', () => {
        const body = savePayload(modules, { ...off, courses: 'view', users: 'bogus' }, { 'legacy.report_export': 'manage_all', bad: 'nope' }, 3);
        expect(body.version).toBe(3);
        expect(Object.keys(body.permissions).length).toBe(MODULE_KEYS.length + 1);
        expect(body.permissions.courses).toBe('view');
        expect(body.permissions.users).toBe('off');
        expect(body.permissions['legacy.report_export']).toBe('manage_all');
        expect(body.permissions.bad).toBeUndefined();
        expect(savePayload(modules, off, {}, -1).version).toBe(0);
    });

    test('countGrants for the list badge', () => {
        expect(countGrants({ a: 'view', b: 'off', c: 'manage_all', d: 'x' })).toBe(2);
        expect(countGrants(null)).toBe(0);
    });
});
