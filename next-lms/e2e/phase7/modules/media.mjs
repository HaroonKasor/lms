/*
 * Phase 7 — Learner media player, notes, AI chat, content progress and TinCan routes
 * (docs/testing/cases/media.md). QA-P7 media courses only; seeded course 54 is read only.
 */
import { t, ok, eq, st, perm, getOk, missing } from '../lib/harness.mjs';
import { req, session, one, sql } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const tincanOff = (id, method, path, actor = 'learner') => t(id, `${method} ${path} answers 404 while TinCan is disabled`, async () => {
    st(await req(path, { method, cookie: actor === 'anonymous' ? undefined : await session('demo-learner'), body: ['GET', 'DELETE'].includes(method) ? undefined : {} }), 404);
}, { role: actor === 'anonymous' ? 'Anonymous' : 'Learner', type: 'error', expected: 'HTTP 404 from the proxy (NEXT_PUBLIC_TINCAN_ENABLED off), before auth or any handler; nothing is read or written.' });
const progress = (cookie, m, body) => req('/api/media/progress', { method: 'POST', cookie, body: { mediaCourseId: m.mediaCourseId, mediaItemId: m.items[0].id, courseId: m.courseId, ...body } });

export default {
    name: 'media',
    catalogue: 'media.md',
    async setup() {
        const m = await fx.openMediaCourse();
        const u = await fx.learner('md');
        const e = await fx.enrol(u.cookie, m.courseId, m.roundId);
        if (e.status !== 200) throw new Error(`enrol ${e.status}`);
        return { m, u };
    },
    tests: [
        tincanOff('TC-MED-0001', 'GET', '/api/content/upload'),
        tincanOff('TC-MED-0002', 'GET', '/api/content/upload', 'anonymous'),
        tincanOff('TC-MED-0003', 'POST', '/api/content/upload'),
        tincanOff('TC-MED-0003L', 'POST', '/api/content/upload'),
        tincanOff('TC-MED-0005', 'POST', '/api/content/upload', 'anonymous'),
        tincanOff('TC-MED-0007', 'PUT', '/api/content/upload'),
        tincanOff('TC-MED-0008', 'PUT', '/api/content/upload'),
        tincanOff('TC-MED-0009', 'PUT', '/api/content/upload', 'anonymous'),
        tincanOff('TC-MED-0011', 'DELETE', '/api/content/upload'),
        tincanOff('TC-MED-0012', 'DELETE', '/api/content/upload'),
        tincanOff('TC-MED-0013', 'DELETE', '/api/content/upload', 'anonymous'),
        tincanOff('TC-MED-0015', 'GET', '/api/content/resolve?src=x'),
        tincanOff('TC-MED-0016', 'GET', '/api/content/resolve?src=x', 'anonymous'),

        getOk('TC-MED-0017', '/api/content/progress', 'learner', { path: '/api/content/progress?contentId=x', expected: 'HTTP 200 resume state for the caller (empty when none).' }),
        perm('TC-MED-0018', 'GET', '/api/content/progress', 'anonymous'),
        t('TC-MED-0020', 'POST /api/content/progress without contentId is rejected', async () => {
            const r = await req('/api/content/progress', { method: 'POST', cookie: await session('demo-learner'), body: {} }); st(r, 400); eq(r.data?.error, 'contentId is required', 'legacy error');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `{ "error": "contentId is required" }`.' }),
        t('TC-MED-0019', 'POST /api/content/progress on a course the caller is not enrolled in is refused', async ({ s }) => {
            const v = await fx.learner('cp');
            const r = await req('/api/content/progress', { method: 'POST', cookie: v.cookie, body: { contentId: 'qa', courseId: s.m.courseId, status: 'in_progress' } });
            ok([403, 404].includes(r.status), `status ${r.status} ${r.text.slice(0, 100)}`);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `Enrollment required` (or 404 for an unknown section); resume state is browser-reported only and never completes a course.' }),
        perm('TC-MED-0021', 'POST', '/api/content/progress', 'anonymous'),

        t('TC-MED-0023', 'POST /api/chat-feedback rejects a rating other than up/down', async () => {
            const r = await req('/api/chat-feedback', { method: 'POST', cookie: await session('demo-learner'), body: { rating: 'meh', assistantMessage: 'x' } });
            st(r, 400); eq(r.data?.error, 'rating must be up or down', 'legacy error');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `{ "error": "rating must be up or down" }`.' }),
        perm('TC-MED-0025', 'POST', '/api/chat-feedback', 'anonymous'),
        t('TC-MED-0027', 'POST /api/chat without messages is rejected before reaching the AI provider', async () => {
            const r = await req('/api/chat', { method: 'POST', cookie: await session('demo-learner'), body: { messages: [] } });
            st(r, 400);
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `Messages are required`; no provider call.' }),
        t('TC-MED-0101', 'POST /api/chat about a clip of a course the caller is not enrolled in is refused', async ({ s }) => {
            const v = await fx.learner('ch');
            const r = await req('/api/chat', { method: 'POST', cookie: v.cookie, body: { messages: [{ role: 'user', content: 'สรุปคลิปนี้' }], mediaCourseId: s.m.mediaCourseId, mediaItemId: s.m.items[0].id } });
            st(r, [403, 404]);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `FORBIDDEN` (not enrolled); the transcript is not sent to the AI provider.' }),
        perm('TC-MED-0029', 'POST', '/api/chat', 'anonymous'),

        t('TC-MED-0043', 'POST /api/notes creates a note on an enrolled course', async ({ s }) => {
            const r = await req('/api/notes', { method: 'POST', cookie: s.u.cookie, body: { courseId: s.m.courseId, body: 'qa-p7 note', positionSeconds: 12, mediaItemId: s.m.items[0].id } });
            st(r, 201); ok(r.data?.item?.id, 'note id'); s.noteId = r.data.item.id;
            eq((await one('SELECT user_id u FROM learner_notes WHERE id=?', [s.noteId]))?.u, s.u.id, 'owner');
        }, { role: 'Learner', expected: 'HTTP 201 `{item:{id}}`; learner_notes row owned by the caller.' }),
        t('TC-MED-0102', 'POST /api/notes on a course the caller is not enrolled in is refused', async ({ s }) => {
            const v = await fx.learner('nn');
            st(await req('/api/notes', { method: 'POST', cookie: v.cookie, body: { courseId: s.m.courseId, body: 'x' } }), 403, 'NOT_ENROLLED');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 `NOT_ENROLLED`.' }),
        t('TC-MED-0103', 'POST /api/notes rejects a negative position', async ({ s }) => {
            st(await req('/api/notes', { method: 'POST', cookie: s.u.cookie, body: { courseId: s.m.courseId, body: 'x', positionSeconds: -1 } }), 400, 'INVALID_POSITION');
        }, { role: 'Learner', type: 'boundary', expected: 'HTTP 400 `INVALID_POSITION`.' }),
        getOk('TC-MED-0041', '/api/notes', 'learner', { title: 'GET /api/notes lists only the caller’s notes', expected: 'HTTP 200 list of the caller’s notes.' }),
        t('TC-MED-0104', 'GET /api/notes never returns another learner’s note', async ({ s }) => {
            const v = await fx.learner('nl');
            const r = await req('/api/notes', { cookie: v.cookie }); st(r, 200); ok(!r.text.includes('qa-p7 note'), 'foreign note listed');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 200 without the other learner’s note.' }),
        perm('TC-MED-0042', 'GET', '/api/notes', 'anonymous'),
        perm('TC-MED-0045', 'POST', '/api/notes', 'anonymous'),
        t('TC-MED-0031', 'PATCH /api/notes/[id] edits the caller’s note', async ({ s }) => {
            st(await req(`/api/notes/${s.noteId}`, { method: 'PATCH', cookie: s.u.cookie, body: { body: 'qa-p7 note edited' } }), 200);
            eq((await one('SELECT body FROM learner_notes WHERE id=?', [s.noteId]))?.body, 'qa-p7 note edited', 'db body');
        }, { role: 'Learner', expected: 'HTTP 200; learner_notes.body updated.' }),
        t('TC-MED-0105', 'PATCH /api/notes/[id] on another learner’s note answers 404', async ({ s }) => {
            const v = await fx.learner('np');
            st(await req(`/api/notes/${s.noteId}`, { method: 'PATCH', cookie: v.cookie, body: { body: 'hijack' } }), 404, 'NOT_FOUND');
            eq((await one('SELECT body FROM learner_notes WHERE id=?', [s.noteId]))?.body, 'qa-p7 note edited', 'unchanged');
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 404 `NOT_FOUND`; the note is unchanged.' }),
        perm('TC-MED-0033', 'PATCH', '/api/notes/[id]', 'anonymous'),
        missing('TC-MED-0034', 'PATCH', '/api/notes/[id]', 'learner', { body: { body: 'x' }, code: 'NOT_FOUND' }),
        t('TC-MED-0036', 'DELETE /api/notes/[id] deletes the caller’s note', async ({ s }) => {
            st(await req(`/api/notes/${s.noteId}`, { method: 'DELETE', cookie: s.u.cookie }), 204);
            ok((await one('SELECT deleted_at d FROM learner_notes WHERE id=?', [s.noteId]))?.d, 'deleted_at set (soft delete)');
            const list = await req('/api/notes', { cookie: s.u.cookie }); ok(!list.text.includes('qa-p7 note edited'), 'note no longer listed');
            st(await req(`/api/notes/${s.noteId}`, { method: 'PATCH', cookie: s.u.cookie, body: { body: 'again' } }), 404, 'NOT_FOUND');
        }, { role: 'Learner', type: 'state transition', expected: 'HTTP 204; learner_notes.deleted_at is set, GET /api/notes no longer lists it, and a later PATCH is HTTP 404.' }),
        perm('TC-MED-0038', 'DELETE', '/api/notes/[id]', 'anonymous'),
        missing('TC-MED-0039', 'DELETE', '/api/notes/[id]', 'learner', { code: 'NOT_FOUND' }),

        t('TC-MED-0047', 'GET /api/media-courses/[id]/player returns items, progress and seek policy to an enrolled learner', async ({ s }) => {
            const r = await req(`/api/media-courses/${s.m.mediaCourseId}/player?courseId=${s.m.courseId}`, { cookie: s.u.cookie });
            st(r, 200); eq(r.data.items.length, 1, 'items'); ok(['FREE', 'NO_SKIP_UNWATCHED'].includes(r.data.seekPolicy), 'seekPolicy');
            ok(!/filePath|storagePath/.test(r.text), 'no storage path');
        }, { role: 'Learner', expected: 'HTTP 200 `{course, items[1], progress, seekPolicy, resume}`; no file paths.' }),
        t('TC-MED-0106', 'GET /api/media-courses/[id]/player refuses a learner who is not enrolled', async ({ s }) => {
            const v = await fx.learner('pl');
            st(await req(`/api/media-courses/${s.m.mediaCourseId}/player`, { cookie: v.cookie }), 403);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403 (`NOT_ENROLLED`/`FORBIDDEN`).' }),
        t('TC-MED-0107', 'GET /api/media-courses/[id]/player refuses a pending enrolment with PENDING_APPROVAL', async () => {
            const m = await fx.openMediaCourse({ approval: 'admin' });
            const v = await fx.learner('pp'); st(await fx.enrol(v.cookie, m.courseId, m.roundId), 200);
            st(await req(`/api/media-courses/${m.mediaCourseId}/player?courseId=${m.courseId}`, { cookie: v.cookie }), 403, 'PENDING_APPROVAL');
        }, { role: 'Pending learner', type: 'permission', expected: 'HTTP 403 `PENDING_APPROVAL`.' }),
        perm('TC-MED-0048', 'GET', '/api/media-courses/[id]/player', 'anonymous'),
        missing('TC-MED-0049', 'GET', '/api/media-courses/[id]/player', 'learner'),
        t('TC-MED-0050', 'GET /api/media/stream/[id] does not stream a YouTube item', async ({ s }) => {
            const r = await req(`/api/media/stream/${s.m.items[0].id}`, { cookie: s.u.cookie });
            st(r, 400, 'NOT_STREAMABLE');
        }, { role: 'Learner', type: 'error', expected: 'HTTP 400 `NOT_STREAMABLE` (YouTube items are embedded by youtubeId).' }),
        t('TC-MED-0051', 'GET /api/media/stream/[id] is reachable anonymously but refuses a non-preview item', async ({ s }) => {
            const r = await req(`/api/media/stream/${s.m.items[0].id}`);
            st(r, [400, 403]); ok(!r.headers.get('content-type')?.startsWith('video/'), 'no video bytes');
        }, { role: 'Anonymous', type: 'permission', expected: 'Proxy lets the request through (preview sections may stream); the handler answers 400/403 and returns no media bytes.' }),
        missing('TC-MED-0052', 'GET', '/api/media/stream/[id]', 'learner'),

        t('TC-MED-0053', 'POST /api/media/progress records progress for an enrolled learner', async ({ s }) => {
            const r = await progress(s.u.cookie, s.m, { position: 5, watchedDelta: 5, duration: 600 });
            st(r, 200);
            const row = await one('SELECT max_position_sec p FROM media_progress WHERE user_id=? AND media_item_id=?', [s.u.id, s.m.items[0].id]);
            ok(row && Number(row.p) <= 10, `stored position ${row?.p}`);
        }, { role: 'Learner', expected: 'HTTP 200; a media_progress row with the (clamped) position.' }),
        t('TC-MED-0108', 'POST /api/media/progress does not complete a clip on one beacon that jumps to the end', async ({ s }) => {
            const r = await progress(s.u.cookie, s.m, { position: 599, watchedDelta: 600, duration: 600 });
            st(r, 200);
            const e = await one('SELECT status FROM enrollments WHERE user_id=? AND course_id=?', [s.u.id, s.m.courseId]);
            ok(e.status !== 'completed', `enrolment completed by a spoofed jump (status ${e.status})`);
        }, { role: 'Learner', type: 'security', data: 'position 599 / watchedDelta 600 / duration 600 sent right after a 5 s beacon', expected: 'HTTP 200 but the course is not completed: credited time is capped by the server clock.' , bug: undefined }),
        t('TC-MED-0109', 'POST /api/media/progress rejects a negative position', async ({ s }) => {
            st(await progress(s.u.cookie, s.m, { position: -1, watchedDelta: 1 }), 400, 'INVALID_PROGRESS');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_PROGRESS`.' }),
        t('TC-MED-0110', 'POST /api/media/progress rejects a string id', async ({ s }) => {
            st(await req('/api/media/progress', { method: 'POST', cookie: s.u.cookie, body: { mediaCourseId: String(s.m.mediaCourseId), mediaItemId: 1, position: 1, watchedDelta: 1 } }), 400, 'INVALID_ID');
        }, { role: 'Learner', type: 'validation', expected: 'HTTP 400 `INVALID_ID`.' }),
        t('TC-MED-0111', 'POST /api/media/progress refuses a learner who is not enrolled', async ({ s }) => {
            const v = await fx.learner('mp'); st(await progress(v.cookie, s.m, { position: 1, watchedDelta: 1 }), 403);
        }, { role: 'Learner', type: 'permission', expected: 'HTTP 403; no media_progress row.' }),
        t('TC-MED-0053R', 'POST /api/media/progress rate-limits the 13th beacon in a minute', async () => {
            const v = await fx.learner('mr'); let last;
            for (let i = 0; i < 13; i += 1) last = await req('/api/media/progress', { method: 'POST', cookie: v.cookie, body: { mediaCourseId: 1, mediaItemId: 1, position: 0, watchedDelta: 0 } });
            st(last, 429);
        }, { role: 'Learner', type: 'boundary', data: '13 beacons from one learner (limit 12 per minute)', expected: 'The 13th beacon is HTTP 429 with `Retry-After`.' }),
        perm('TC-MED-0055', 'POST', '/api/media/progress', 'anonymous'),
    ],
};
