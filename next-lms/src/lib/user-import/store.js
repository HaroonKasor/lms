import crypto from 'node:crypto';

const TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 20;
const imports = globalThis.__NEXT_LMS_USER_IMPORTS__ || new Map();
globalThis.__NEXT_LMS_USER_IMPORTS__ = imports;

function prune(now = Date.now()) {
    for (const [id, value] of imports) {
        if (value.expiresAt <= now) imports.delete(id);
    }
    while (imports.size >= MAX_ENTRIES) imports.delete(imports.keys().next().value);
}

export function createImport({ adminId, fileName, rows, totals }) {
    prune();
    const importId = crypto.randomBytes(32).toString('base64url');
    imports.set(importId, {
        importId,
        adminId: String(adminId),
        fileName: String(fileName || 'import.csv'),
        rows,
        totals,
        createdAt: Date.now(),
        expiresAt: Date.now() + TTL_MS,
        imported: null,
    });
    return importId;
}

export function getImport(importId, adminId) {
    prune();
    const item = imports.get(String(importId || ''));
    if (!item || item.adminId !== String(adminId)) return null;
    return item;
}

/**
 * Claims an import for one confirm. Synchronous check-and-set (no await in
 * between), so of N parallel confirms exactly one wins (QA round 2 F9).
 */
export function claimImport(item) {
    if (!item || item.imported || item.claimed) return false;
    item.claimed = true;
    return true;
}

export function markImported(item, summary) {
    item.imported = summary;
    return item;
}

export function clearImportStore() {
    imports.clear();
}

export const IMPORT_TTL_MS = TTL_MS;
