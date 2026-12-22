// Thin wrappers for the media admin pages (docs/specs/media.md and the
// /api/admin/media/** route files). Every call resolves to apiFetch's
// { ok, status, data, error } and never throws. The MP4 upload goes through
// XMLHttpRequest because fetch() cannot report upload progress.

import { apiFetch, normaliseError } from '@/lib/client/apiFetch';

export const MEDIA_ROUTES = {
    library: '/admin-dashboard/media',
    libraryNew: '/admin-dashboard/media?new=1',
    libraryEdit: (id) => `/admin-dashboard/media?edit=${encodeURIComponent(id)}`,
    categories: '/admin-dashboard/media/categories',
    transcripts: '/admin-dashboard/media/transcripts',
    transcriptEdit: (id) => `/admin-dashboard/media/transcripts?edit=${encodeURIComponent(id)}`,
    courses: '/admin-dashboard/media/courses',
    courseNew: '/admin-dashboard/media/courses?new=1',
    courseEdit: (id) => `/admin-dashboard/media/courses?edit=${encodeURIComponent(id)}`,
    courseAdminEdit: (id) => `/admin-dashboard/learn/course?edit=${encodeURIComponent(id)}`,
    learnerPlay: (courseId) => `/courses/${encodeURIComponent(courseId)}/play`,
    stream: (itemId) => `/api/media/stream/${encodeURIComponent(itemId)}`,
};

const enc = encodeURIComponent;

// Categories (admin only on the server)
export const listMediaCategories = () => apiFetch('/api/admin/media/categories');
export const createMediaCategory = (body) => apiFetch('/api/admin/media/categories', { method: 'POST', body });
export const updateMediaCategory = (id, body) => apiFetch(`/api/admin/media/categories/${enc(id)}`, { method: 'PUT', body });
export const deleteMediaCategory = (id) => apiFetch(`/api/admin/media/categories/${enc(id)}`, { method: 'DELETE' });
export const reorderMediaCategories = (ids) => apiFetch('/api/admin/media/categories/reorder', { method: 'POST', body: { ids } });

// Items
export function listMediaItems({ page = 1, q = '', type = '', active = '', categoryId = '' } = {}) {
    const p = new URLSearchParams({ page: String(page) });
    if (q) p.set('q', q);
    if (type) p.set('type', type);
    if (active) p.set('active', active === 'active' ? 'true' : 'false');
    if (categoryId) p.set('categoryId', String(categoryId));
    return apiFetch(`/api/admin/media/items?${p}`);
}
export const getMediaItem = (id) => apiFetch(`/api/admin/media/items/${enc(id)}`);
export const createYouTubeItem = (body) => apiFetch('/api/admin/media/items', { method: 'POST', body });
export const updateMediaItem = (id, body) => apiFetch(`/api/admin/media/items/${enc(id)}`, { method: 'PUT', body });
export const deleteMediaItem = (id) => apiFetch(`/api/admin/media/items/${enc(id)}`, { method: 'DELETE' });
export const toggleMediaItem = (id, active) => apiFetch(`/api/admin/media/items/${enc(id)}/toggle`, { method: 'POST', body: { active } });

// Transcripts
export const listTranscripts = () => apiFetch('/api/admin/media/transcripts');
export const getTranscript = (id) => apiFetch(`/api/admin/media/transcripts/${enc(id)}`);
export const saveTranscript = (id, segments) => apiFetch(`/api/admin/media/transcripts/${enc(id)}`, { method: 'PUT', body: { segments } });
export const retryTranscript = (id) => apiFetch(`/api/admin/media/transcripts/${enc(id)}/retry`, { method: 'POST' });

// Media courses
export const listMediaCourses = () => apiFetch('/api/admin/media/courses');
export const getMediaCourse = (id) => apiFetch(`/api/admin/media/courses/${enc(id)}`);
export const createMediaCourse = (body) => apiFetch('/api/admin/media/courses', { method: 'POST', body });
export const updateMediaCourse = (id, body) => apiFetch(`/api/admin/media/courses/${enc(id)}`, { method: 'PUT', body });
export const deleteMediaCourse = (id) => apiFetch(`/api/admin/media/courses/${enc(id)}`, { method: 'DELETE' });
export const setMediaCourseItems = (id, mediaItemIds) => apiFetch(`/api/admin/media/courses/${enc(id)}/items`, { method: 'PUT', body: { mediaItemIds } });
export const listPickerItems = () => apiFetch('/api/admin/media/courses/picker');

// Authored courses (binding a media course to a course of type MEDIA)
export const listAuthoredCourses = () => apiFetch('/api/admin/courses');
export const bindCourseToMedia = (courseId, mediaCourseId) => apiFetch(`/api/admin/courses/${enc(courseId)}`, { method: 'PATCH', body: { mediaCourseId: Number(mediaCourseId) } });

/** Media usage: item id → [{ id, title }] of media courses (fetched one course at a time, capped). */
export async function loadUsage(limit = 40) {
    const list = await listMediaCourses();
    if (!list.ok || !Array.isArray(list.data)) return null;
    const usage = new Map();
    for (const course of list.data.slice(0, limit)) {
        const res = await getMediaCourse(course.id);
        if (!res.ok) continue;
        for (const row of res.data?.items || []) {
            const key = String(row.mediaItemId);
            if (!usage.has(key)) usage.set(key, []);
            usage.get(key).push({ id: course.id, title: course.title });
        }
    }
    return { usage, complete: list.data.length <= limit };
}

/**
 * Upload one MP4 as a raw body with progress. The title header must be
 * Latin-1, so a Thai title is sent percent-free as a placeholder and the real
 * title is saved with a PUT right after (see uploadAndName).
 * Resolves to { ok, status, data, error } like apiFetch; never throws.
 */
export function uploadMp4(file, { title, categoryId, onProgress, signal } = {}) {
    return new Promise((resolve) => {
        if (typeof XMLHttpRequest === 'undefined') {
            resolve({ ok: false, status: 0, data: null, error: { status: 0, code: 'NETWORK_ERROR', message: 'อัปโหลดไม่ได้ในเบราว์เซอร์นี้', field: null } });
            return;
        }
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/admin/media/items/upload');
        xhr.withCredentials = true;
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.setRequestHeader('Content-Type', 'video/mp4');
        xhr.setRequestHeader('x-media-title', title);
        if (categoryId) xhr.setRequestHeader('x-media-category-id', String(categoryId));
        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) onProgress?.(Math.min(99, Math.floor((event.loaded / event.total) * 100)));
        };
        const fail = (code) => resolve({ ok: false, status: 0, data: null, error: { status: 0, code, message: '', field: null } });
        xhr.onerror = () => fail('NETWORK_ERROR');
        xhr.onabort = () => fail('ABORTED');
        xhr.onload = () => {
            let data = null;
            try {
                data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
            } catch {
                data = null;
            }
            if (xhr.status >= 200 && xhr.status < 300) {
                onProgress?.(100);
                resolve({ ok: true, status: xhr.status, data });
                return;
            }
            resolve({ ok: false, status: xhr.status, data, error: { status: xhr.status, ...normaliseError(xhr.status, data) } });
        };
        signal?.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(file);
    });
}

/** ASCII-only stand-in for the upload header; the real title follows in a PUT. */
export function headerSafeTitle(title, fileName) {
    const ascii = (value) => String(value || '').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
    return (ascii(title) || ascii(String(fileName || '').replace(/\.mp4$/i, '')) || 'video').slice(0, 120);
}
