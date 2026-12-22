// Pure logic for the group permission matrix (docs/specs/rbac.md §2, §7.2;
// Figma 604:67021 R2.x). No React, unit tested in matrix.test.js.
//
// The catalogue (GET /api/admin/rbac/modules) gives each mod its key,
// category and the levels it offers. The screen shows four columns in a fixed
// order; a level the mod does not offer is drawn as "—".

import { LEVEL_SCOPES } from '@/lib/rbac/catalogue';

/** The four columns, low to high (spec §2.1). */
export const COLUMNS = Object.freeze(['off', 'view', 'manage_own', 'manage_all']);

/** Modules whose "own" / "all" levels only read (spec §3: dashboard, reports). */
export const READ_ONLY_MODULES = Object.freeze(new Set(['dashboard', 'reports']));

/**
 * Display categories, in Figma order. `core` (the dashboard) sits in the
 * reports card, as in R2.1 and R3.1.
 */
export const CATEGORY_ORDER = Object.freeze([
    { key: 'people', sources: ['people'] },
    { key: 'learning', sources: ['learning'] },
    { key: 'content', sources: ['content'] },
    { key: 'testbank', sources: ['testbank'] },
    { key: 'reports', sources: ['core', 'reports'] },
    { key: 'system', sources: ['system'] },
]);

/** Row order inside the cards (Figma R2.1 / R3.1); unknown keys follow, alphabetically. */
export const MODULE_ORDER = Object.freeze([
    'users',
    'groups',
    'course_categories',
    'courses',
    'enrolments',
    'certificates',
    'certificate_templates',
    'questionnaires',
    'media',
    'media_categories',
    'books',
    'lesson_packages',
    'uploads',
    'question_bank',
    'assessments',
    'dashboard',
    'reports',
    'lrs',
    'ai_insights',
    'chat_kb',
    'audit_log',
    'contact_messages',
    'system',
]);

const RANK = { none: 0, own: 1, all: 2 };
const isLevel = (value) => COLUMNS.includes(value);

/** Keep only well-formed catalogue rows (key, category, levels ⊆ COLUMNS). */
export function normaliseCatalogue(data) {
    const list = Array.isArray(data?.modules) ? data.modules : [];
    return list
        .filter((item) => item && typeof item.key === 'string' && item.key && Array.isArray(item.levels))
        .map((item) => ({
            key: item.key,
            category: typeof item.category === 'string' && item.category ? item.category : 'other',
            levels: COLUMNS.filter((level) => item.levels.includes(level)),
        }))
        .filter((item) => item.levels.includes('off'));
}

const orderOf = (key) => {
    const index = MODULE_ORDER.indexOf(key);
    return index === -1 ? MODULE_ORDER.length : index;
};

/** Modules grouped into the display categories: [{ key, modules }], empty categories dropped. */
export function buildCategories(modules) {
    const known = new Set(CATEGORY_ORDER.flatMap((item) => item.sources));
    const sort = (list) => [...list].sort((a, b) => orderOf(a.key) - orderOf(b.key) || a.key.localeCompare(b.key));
    const out = CATEGORY_ORDER.map((item) => ({ key: item.key, modules: sort(modules.filter((mod) => item.sources.includes(mod.category))) }));
    const extra = [...new Set(modules.filter((mod) => !known.has(mod.category)).map((mod) => mod.category))].sort();
    for (const key of extra) out.push({ key, modules: sort(modules.filter((mod) => mod.category === key)) });
    return out.filter((item) => item.modules.length > 0);
}

/** The highest level a mod offers. */
export function maxLevel(mod) {
    return [...mod.levels].sort((a, b) => COLUMNS.indexOf(a) - COLUMNS.indexOf(b)).pop() || 'off';
}

/** A complete draft (every mod present, unknown or unsupported values → off). */
export function completeDraft(modules, permissions) {
    const source = permissions && typeof permissions === 'object' ? permissions : {};
    return Object.fromEntries(modules.map((mod) => [mod.key, mod.levels.includes(source[mod.key]) ? source[mod.key] : 'off']));
}

/** ADMINISTRATOR: the matrix is locked at the highest level everywhere (owner decision, R2.5). */
export function lockedDraft(modules) {
    return Object.fromEntries(modules.map((mod) => [mod.key, maxLevel(mod)]));
}

/** Tri-state of a category header: 'on' (all at max), 'off' (all off) or 'mixed'. */
export function categoryState(modules, draft) {
    if (modules.every((mod) => draft[mod.key] === maxLevel(mod))) return 'on';
    if (modules.every((mod) => (draft[mod.key] || 'off') === 'off')) return 'off';
    return 'mixed';
}

/** aria-checked value for a tri-state. */
export const ariaChecked = (state) => (state === 'on' ? 'true' : state === 'off' ? 'false' : 'mixed');

/** Clicking the header: all on → all off; otherwise everything to its max (spec §7.2). */
export function toggleCategory(draft, modules) {
    const target = categoryState(modules, draft) === 'on' ? () => 'off' : (mod) => maxLevel(mod);
    const next = { ...draft };
    for (const mod of modules) next[mod.key] = target(mod);
    return next;
}

/** Set one mod, refusing a level it does not offer. */
export function setLevel(draft, mod, level) {
    if (!mod || !mod.levels.includes(level) || draft[mod.key] === level) return draft;
    return { ...draft, [mod.key]: level };
}

/** Number of modules above off. */
export function grantedCount(modules, draft) {
    return modules.filter((mod) => (draft[mod.key] || 'off') !== 'off').length;
}

/** Does going from → to lower either scope? (Same rule as the server, spec §6.) */
export function lowers(from, to) {
    const a = LEVEL_SCOPES[isLevel(from) ? from : 'off'];
    const b = LEVEL_SCOPES[isLevel(to) ? to : 'off'];
    return RANK[b.read] < RANK[a.read] || RANK[b.write] < RANK[a.write];
}

/** The changed modules, in display order: [{ key, from, to, lowered }]. */
export function diffDrafts(modules, base, draft) {
    return [...modules]
        .sort((a, b) => orderOf(a.key) - orderOf(b.key) || a.key.localeCompare(b.key))
        .filter((mod) => (base[mod.key] || 'off') !== (draft[mod.key] || 'off'))
        .map((mod) => {
            const from = base[mod.key] || 'off';
            const to = draft[mod.key] || 'off';
            return { key: mod.key, from, to, lowered: lowers(from, to) };
        });
}

/**
 * Who will be signed out when this save runs (spec §6): every member, when
 * an ACTIVE group loses any scope, or when a permission-carrying group is
 * deactivated. Otherwise nobody.
 */
export function signOutCount({ changes = [], memberCount = 0, active = true, deactivating = false, carries = false }) {
    const members = Math.max(0, Number(memberCount) || 0);
    if (deactivating && carries) return members;
    if (active && changes.some((change) => change.lowered)) return members;
    return 0;
}

/**
 * 409 STALE_VERSION: the server's current grants become the new base; the
 * modules this person changed stay changed on top of it, everything else
 * follows the server (so a re-save does not undo the other person's edits).
 */
export function rebase(modules, { base, draft, server }) {
    const fresh = completeDraft(modules, server);
    const next = { ...fresh };
    for (const mod of modules) {
        if ((base[mod.key] || 'off') !== (draft[mod.key] || 'off')) next[mod.key] = draft[mod.key];
    }
    return { base: fresh, draft: next };
}

/**
 * PUT body: the full state of the known modules plus the unknown grants sent
 * back unchanged (the server accepts them only when equal to what it stores).
 */
export function savePayload(modules, draft, unknownGrants, version) {
    const permissions = {};
    for (const [key, level] of Object.entries(unknownGrants || {})) {
        if (typeof key === 'string' && isLevel(level)) permissions[key] = level;
    }
    for (const mod of modules) permissions[mod.key] = mod.levels.includes(draft[mod.key]) ? draft[mod.key] : 'off';
    return { version: Number.isSafeInteger(version) && version >= 0 ? version : 0, permissions };
}

/** Number of grants above off in a stored permissions map (list badge "มีสิทธิ์ N"). */
export function countGrants(permissions) {
    return Object.values(permissions || {}).filter((level) => isLevel(level) && level !== 'off').length;
}
