// Notes for the player's notes tab, over /api/notes (docs/specs/phase2-notes.md).
// Every call goes through apiFetch, so the result is always { ok, status, data, error }.

import { apiFetch } from '@/lib/client/apiFetch';
import { MAX_POSITION } from './time';

export const NOTE_MAX = 5000;
export const NOTES_PAGE_SIZE = 50;

/** Seconds → the integer 0–86,400 the API accepts, or null. */
export function notePosition(seconds) {
    const value = Math.floor(Number(seconds));
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.min(value, MAX_POSITION);
}

export function listNotes(courseId, { page = 1, signal } = {}) {
    const query = new URLSearchParams({ courseId: String(courseId), page: String(page), pageSize: String(NOTES_PAGE_SIZE) });
    return apiFetch(`/api/notes?${query}`, { signal });
}

export function createNote({ courseId, mediaItemId, positionSeconds, body }) {
    const payload = { courseId: Number(courseId), body };
    if (Number.isSafeInteger(Number(mediaItemId)) && Number(mediaItemId) > 0) payload.mediaItemId = Number(mediaItemId);
    const position = notePosition(positionSeconds);
    if (position !== null) payload.positionSeconds = position;
    return apiFetch('/api/notes', { method: 'POST', body: payload });
}

export function updateNote(id, { body }) {
    return apiFetch(`/api/notes/${Number(id)}`, { method: 'PATCH', body: { body } });
}

export function deleteNote(id) {
    return apiFetch(`/api/notes/${Number(id)}`, { method: 'DELETE' });
}
