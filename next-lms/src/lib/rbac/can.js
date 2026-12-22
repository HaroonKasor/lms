// The pure RBAC evaluator (docs/specs/rbac.md §2, §5). No database: group
// grants are passed in as data (phase 1b adds the loader).
import { BUILT_IN_BASELINE, LEVEL_SCOPES, LEVELS, MODULES, OWN_RULES, SCOPES, builtInRole } from './catalogue';

const RANK = { none: 0, own: 1, all: 2 };
const maxScope = (a, b) => (RANK[a] >= RANK[b] ? a : b);

/**
 * Effective permissions = built-in baseline ∪ every ACTIVE group's grants,
 * per module and per dimension (max). Unknown modules and levels a module does
 * not offer are ignored (deny by default); a group can never lower the baseline.
 * groups: [{ active?: boolean, grants: { [module]: level } }]
 */
export function effectivePermissions({ role, groups = [] } = {}) {
    const base = BUILT_IN_BASELINE[builtInRole(role)];
    const out = {};
    for (const [key, scopes] of Object.entries(base)) out[key] = { read: scopes.read, write: scopes.write };
    for (const group of groups) {
        if (!group || group.active === false) continue;
        for (const [key, level] of Object.entries(group.grants || {})) {
            const definition = MODULES[key];
            if (!definition || !LEVELS.includes(level) || !definition.levels.includes(level)) continue;
            const scopes = LEVEL_SCOPES[level];
            out[key] = { read: maxScope(out[key].read, scopes.read), write: maxScope(out[key].write, scopes.write) };
        }
    }
    return out;
}

/** need: 'view' (read ≥ own) | 'manage' (write ≥ own) | 'viewAll' | 'manageAll' | 'any' (read or write ≥ own). */
export function scopeFor(permissions, module, need) {
    const scopes = permissions?.[module];
    if (!scopes) return 'none';
    if (need === 'any') return maxScope(scopes.read, scopes.write);
    const scope = need === 'view' || need === 'viewAll' ? scopes.read : scopes.write;
    if ((need === 'viewAll' || need === 'manageAll') && scope !== 'all') return 'none';
    return SCOPES.includes(scope) ? scope : 'none';
}

/**
 * can(permissions, module, need, { resource, owns }) → true | false | 'own'.
 * 'own' (no resource given) means: allowed for the caller's own records only;
 * list queries must then use scopeWhere(). With a resource, `owns(resource)`
 * decides (the module's own rule, spec §3).
 */
export function can(permissions, module, need, { resource, owns } = {}) {
    const scope = scopeFor(permissions, module, need);
    if (scope === 'all') return true;
    if (scope === 'none') return false;
    if (resource === undefined) return 'own';
    return typeof owns === 'function' ? Boolean(owns(resource)) : false;
}

/**
 * Prisma `where` fragments for list queries per own rule. `fields` names the
 * relation paths of the model being listed, e.g. { createdBy: 'createdById' }
 * or { assignedCourse: 'courseId' }.
 */
export const OWNER_WHERE = Object.freeze({
    [OWN_RULES.C]: (uid, fields = {}) => ({ [fields.createdBy || 'createdById']: uid }),
    [OWN_RULES.A]: (uid, fields = {}) => ({ [fields.course || 'course']: { course_instructors: { some: { userId: uid } } } }),
    [OWN_RULES.CA]: (uid, fields = {}) => ({ OR: [
        { [fields.course || 'course']: { createdById: uid } },
        { [fields.course || 'course']: { course_instructors: { some: { userId: uid } } } },
    ] }),
});

/** A sentinel `where` that matches nothing (deny-by-default for lists). */
export const MATCH_NOTHING = Object.freeze({ id: { in: [] } });

/**
 * scopeWhere(permissions, module, need, uid, fields) → {} (all) | owner filter
 * (own) | MATCH_NOTHING (none).
 */
export function scopeWhere(permissions, module, need, uid, fields = {}) {
    const scope = scopeFor(permissions, module, need);
    if (scope === 'all') return {};
    if (scope === 'none') return MATCH_NOTHING;
    const rule = MODULES[module]?.own;
    const build = OWNER_WHERE[rule];
    return build ? build(uid, fields) : MATCH_NOTHING;
}

/** Default need of a request method (spec §5.2). */
export const needForMethod = (method) => (['GET', 'HEAD', 'OPTIONS'].includes(String(method || '').toUpperCase()) ? 'view' : 'manage');
