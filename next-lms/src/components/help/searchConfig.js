// Plain module (no 'use client'): server pages and the client field share these.
export const SEARCH_DELAY_MS = 350;
export const MIN_QUERY = 2;
export const MAX_QUERY = 100;

/** "/help?q=…" for a typed query, or "/help" when it is empty. */
export function searchUrl(value) {
    const q = String(value || '').trim().slice(0, MAX_QUERY);
    return q ? `/help?q=${encodeURIComponent(q)}` : '/help';
}
