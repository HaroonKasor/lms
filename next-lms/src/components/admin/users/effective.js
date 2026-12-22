// Pure helpers for the user's effective permissions (Figma R3.1 610:71577,
// GET /api/users/:id/permissions, docs/specs/rbac.md §2.3, §7.3). Unit tested.

import { LEVEL_SCOPES } from '@/lib/rbac/catalogue';

const NONE = { read: 'none', write: 'none' };
const SCOPES = ['none', 'own', 'all'];
const scope = (value) => (SCOPES.includes(value) ? value : 'none');

/** read / write scopes one source gives (baseline pair, or a group level). */
export function sourceScopes(source) {
    if (!source || typeof source !== 'object') return NONE;
    if (source.type === 'baseline') return { read: scope(source.read), write: scope(source.write) };
    return LEVEL_SCOPES[source.level] || NONE;
}

/** Normalise the API rows: keep well-formed modules only. */
export function normaliseModules(data) {
    const list = Array.isArray(data?.modules) ? data.modules : [];
    return list
        .filter((item) => item && typeof item.key === 'string' && item.key)
        .map((item) => ({
            key: item.key,
            category: typeof item.category === 'string' && item.category ? item.category : 'other',
            read: scope(item.read),
            write: scope(item.write),
            sources: Array.isArray(item.sources) ? item.sources.filter((source) => source && typeof source === 'object') : [],
        }));
}

/** A module grants something when either scope is above none. */
export const hasAccess = (module) => module.read !== 'none' || module.write !== 'none';

const sourceKey = (source) => (source.type === 'baseline' ? 'baseline' : `group:${source.groupId ?? source.name}`);

/**
 * Which sources give the effective level, as chips (Figma R3.1, notes 8):
 * - one set of sources for both scopes → plain chips;
 * - different sources per scope → "ดู: …" chips, then "แก้ไข: …" chips.
 * Chip: { kind: 'role' | 'group', role?, name?, dimension?: 'read' | 'write' }.
 */
export function attributions(module) {
    const readers = module.read === 'none' ? [] : module.sources.filter((source) => sourceScopes(source).read === module.read);
    const writers = module.write === 'none' ? [] : module.sources.filter((source) => sourceScopes(source).write === module.write);
    const chip = (source, dimension) => ({
        kind: source.type === 'baseline' ? 'role' : 'group',
        role: source.role,
        name: source.name,
        groupId: source.groupId ?? null,
        ...(dimension ? { dimension } : {}),
    });
    const readKeys = readers.map(sourceKey).sort().join('|');
    const writeKeys = writers.map(sourceKey).sort().join('|');
    if (!writers.length || readKeys === writeKeys) return readers.map((source) => chip(source));
    if (!readers.length) return writers.map((source) => chip(source));
    return [...readers.map((source) => chip(source, 'read')), ...writers.map((source) => chip(source, 'write'))];
}
