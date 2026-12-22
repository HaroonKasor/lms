/*
 * Phase 7 — Media library administration: categories, items (YouTube + MP4 upload), media courses,
 * transcripts (docs/testing/cases/media-admin.md). QA-P7 media rows only.
 */
import { t, ok, eq, st, perm, pageGate, pageRenders, getOk, missing, idor } from '../lib/harness.mjs';
import { req, session, one, sql, BASE, RUN } from '../lib/core.mjs';
import * as fx from '../lib/fixtures.mjs';

const AM = '/api/admin/media';
const MP4 = Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d6d703431', 'hex'), Buffer.alloc(64)]);
const uploadMp4 = (cookie, bytes = MP4, headers = {}) => req(`${AM}/items/upload`, { method: 'POST', cookie, raw: bytes, headers: { 'content-type': 'video/mp4', 'x-media-title': `${fx.TAG} mp4`, ...headers } });

export default {
    name: 'media-admin',
    catalogue: 'media-admin.md',
    async setup() {
        const admin = await session('demo-admin');
        const item = await fx.mediaItem({ cookie: admin });
        const mc = await fx.mediaCourse({ cookie: admin, items: [item] });
        const tr = await one('SELECT id FROM transcripts WHERE media_item_id=?', [item.id]);
        const other = await fx.instructor('mo');
        fx.onLateCleanup(async () => { await sql('DELETE FROM media_categories WHERE name LIKE ?', [`${fx.TAG}%`]).catch(() => {}); });
        return { admin, item, mc, other, ids: { id: item.id, transcriptId: tr?.id, mcId: mc.id }, transcriptId: tr?.id, ownedMarker: fx.TAG };
    },
    tests: [
        getOk('TC-MAD-0061', `${AM}/categories`, 'admin', { expected: 'HTTP 200 media categories.' }),
        t('TC-MAD-0064', 'POST /api/admin/media/categories creates a category; an empty name is refused', async ({ s }) => {
            const r = await req(`${AM}/categories`, { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} หมวดสื่อ` } });
            st(r, [200, 201]); s.cat = r.data.id ?? r.data.category?.id;
            const r2 = await req(`${AM}/categories`, { method: 'POST', cookie: s.admin, body: { name: `${fx.TAG} หมวดสื่อ 2` } }); s.cat2 = r2.data.id ?? r2.data.category?.id;
            st(await req(`${AM}/categories`, { method: 'POST', cookie: s.admin, body: { name: '' } }), 400, 'INVALID_NAME');
        }, { role: 'Admin', expected: 'HTTP 200/201 category; empty name → HTTP 400 `INVALID_NAME`.' }),
        getOk('TC-MAD-0042', `${AM}/categories/[id]`, 'admin', { path: ({ s }) => `${AM}/categories/${s.cat}`, expected: 'HTTP 200 the category.' }),
        t('TC-MAD-0047', 'PUT /api/admin/media/categories/[id] renames the category', async ({ s }) => {
            st(await req(`${AM}/categories/${s.cat}`, { method: 'PUT', cookie: s.admin, body: { name: `${fx.TAG} หมวดใหม่` } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-MAD-0069', 'POST /api/admin/media/categories/reorder reorders; duplicate ids are refused', async ({ s }) => {
            st(await req(`${AM}/categories/reorder`, { method: 'POST', cookie: s.admin, body: { ids: [s.cat2, s.cat] } }), 200);
            st(await req(`${AM}/categories/reorder`, { method: 'POST', cookie: s.admin, body: { ids: [s.cat, s.cat] } }), 400, 'INVALID_ORDER');
        }, { role: 'Admin', expected: 'HTTP 200; duplicate ids → HTTP 400 `INVALID_ORDER`.' }),
        t('TC-MAD-0054', 'DELETE /api/admin/media/categories/[id] refuses a category with items, deletes an empty one', async ({ s }) => {
            const it = await fx.mediaItem({ cookie: s.admin, extra: { categoryId: s.cat } });
            st(await req(`${AM}/categories/${s.cat}`, { method: 'DELETE', cookie: s.admin }), 409, 'CATEGORY_NOT_EMPTY');
            st(await req(`${AM}/categories/${s.cat2}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
            await req(`${AM}/items/${it.id}`, { method: 'PUT', cookie: s.admin, body: { categoryId: null } });
        }, { role: 'Admin', type: 'state transition', expected: 'With items → HTTP 409 `CATEGORY_NOT_EMPTY`; empty → HTTP 200/204.' }),

        getOk('TC-MAD-0085', `${AM}/items`, 'admin', { bug: 'P7-BUG-006', check: (r, { s }) => ok(r.text.includes(`"id":${s.item.id}`), 'QA item'), expected: 'HTTP 200 paged items (20 per page) including the QA item.' }),
        t('TC-MAD-0088', 'POST /api/admin/media/items creates a YouTube item and queues a transcript; a bad URL is refused', async ({ s }) => {
            eq(s.item.type, 'YOUTUBE', 'type'); ok(s.transcriptId, 'transcript queued');
            st(await req(`${AM}/items`, { method: 'POST', cookie: s.admin, body: { title: 'x', youtubeUrl: 'https://evil.example/watch?v=x' } }), 400, 'INVALID_YOUTUBE_ID');
            st(await req(`${AM}/items`, { method: 'POST', cookie: s.admin, body: { title: 'x'.repeat(121), youtubeId: 'abcdefghijk' } }), 400, 'INVALID_TITLE');
        }, { role: 'Admin', expected: 'HTTP 201 YouTube item with a QUEUED transcript; a non-YouTube URL → HTTP 400 `INVALID_YOUTUBE_ID`; 121-character title → HTTP 400 `INVALID_TITLE`.' }),
        t('TC-MAD-0093', 'POST /api/admin/media/items/upload stores an MP4; non-MP4 bytes are refused', async ({ s }) => {
            const r = await uploadMp4(s.admin);
            st(r, [200, 201]); const id = r.data.id ?? r.data.item?.id; ok(id, 'item id');
            fx.onLateCleanup((a) => req(`${AM}/items/${id}`, { method: 'DELETE', cookie: a }));
            ok(!/filePath|storagePath/.test(r.text), 'no storage path in response');
            st(await uploadMp4(s.admin, Buffer.from('<html>not a video</html>')), 400);
            st(await uploadMp4(s.admin, MP4, { 'x-media-category-id': 'abc' }), 400, 'INVALID_CATEGORY_ID');
        }, { role: 'Admin', type: 'security', bug: 'P7-BUG-006', expected: 'MP4 magic bytes → HTTP 201 without a storage path; HTML bytes → HTTP 400; a non-numeric category header → HTTP 400 `INVALID_CATEGORY_ID`.' }),
        getOk('TC-MAD-0098', `${AM}/items/[id]`, 'admin', { path: ({ s }) => `${AM}/items/${s.item.id}`, expected: 'HTTP 200 item.' }),
        t('TC-MAD-0103', 'PUT /api/admin/media/items/[id] updates the title', async ({ s }) => {
            st(await req(`${AM}/items/${s.item.id}`, { method: 'PUT', cookie: s.admin, body: { title: `${fx.TAG} clip renamed` } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-MAD-0117', 'POST /api/admin/media/items/[id]/toggle deactivates and reactivates an item', async ({ s }) => {
            st(await req(`${AM}/items/${s.item.id}/toggle`, { method: 'POST', cookie: s.admin, body: { active: false } }), 200);
            const picker = await req(`${AM}/courses/picker`, { cookie: s.admin });
            ok(!picker.text.includes(`"id":${s.item.id},`), 'inactive item hidden from picker');
            st(await req(`${AM}/items/${s.item.id}/toggle`, { method: 'POST', cookie: s.admin, body: { active: true } }), 200);
        }, { role: 'Admin', type: 'state transition', expected: 'HTTP 200; while inactive the item is not in the course picker; reactivation → HTTP 200.' }),
        t('TC-MAD-0110', 'DELETE /api/admin/media/items/[id] refuses an item used by a media course', async ({ s }) => {
            const r = await req(`${AM}/items/${s.item.id}`, { method: 'DELETE', cookie: s.admin });
            st(r, 409, 'MEDIA_IN_USE'); ok(Array.isArray(r.data.courses ?? r.data.error?.courses), 'courses list');
            const free = await fx.mediaItem({ cookie: s.admin });
            st(await req(`${AM}/items/${free.id}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
        }, { role: 'Admin', type: 'state transition', expected: 'In use → HTTP 409 `MEDIA_IN_USE` with `{courses}`; an unused item → HTTP 200/204.' }),

        getOk('TC-MAD-0077', `${AM}/courses`, 'admin', { check: (r, { s }) => ok(r.text.includes(`"id":${s.mc.id}`), 'QA media course'), expected: 'HTTP 200 media courses.' }),
        getOk('TC-MAD-0074', `${AM}/courses/picker`, 'admin', { expected: 'HTTP 200 picker list (active items only).' }),
        t('TC-MAD-0080', 'POST /api/admin/media/courses validates the completion rule', async ({ s }) => {
            st(await req(`${AM}/courses`, { method: 'POST', cookie: s.admin, body: { title: 'x', completionMode: 'PERCENT', completionPercent: 0 } }), 400, 'INVALID_COMPLETION');
            ok(s.mc.response.status === 200 || s.mc.response.status === 201, 'setup create succeeded');
        }, { role: 'Admin', type: 'validation', expected: 'Setup create → HTTP 200/201; PERCENT with 0 → HTTP 400 `INVALID_COMPLETION`.' }),
        getOk('TC-MAD-0023', `${AM}/courses/[id]`, 'admin', { path: ({ s }) => `${AM}/courses/${s.mc.id}`, expected: 'HTTP 200 media course with items.' }),
        t('TC-MAD-0028', 'PUT /api/admin/media/courses/[id] updates the title', async ({ s }) => {
            st(await req(`${AM}/courses/${s.mc.id}`, { method: 'PUT', cookie: s.admin, body: { title: `${fx.TAG} media renamed` } }), 200);
        }, { role: 'Admin', expected: 'HTTP 200.' }),
        t('TC-MAD-0124', 'PUT /api/admin/media/courses/[id]/items sets the ordered items; an unknown item is refused', async ({ s }) => {
            st(await req(`${AM}/courses/${s.mc.id}/items`, { method: 'PUT', cookie: s.admin, body: { mediaItemIds: [s.item.id] } }), 200);
            st(await req(`${AM}/courses/${s.mc.id}/items`, { method: 'PUT', cookie: s.admin, body: { mediaItemIds: [999999999] } }), [400, 404]);
        }, { role: 'Admin', expected: 'HTTP 200; an unknown item id → HTTP 400/404.' }),
        t('TC-MAD-0035', 'DELETE /api/admin/media/courses/[id] refuses a media course bound to an LMS course', async ({ s }) => {
            const c = await fx.course({ type: 'MEDIA', mediaCourseId: s.mc.id });
            st(await req(`${AM}/courses/${s.mc.id}`, { method: 'DELETE', cookie: s.admin }), [409]);
            const free = await fx.mediaCourse({ cookie: s.admin });
            st(await req(`${AM}/courses/${free.id}`, { method: 'DELETE', cookie: s.admin }), [200, 204]);
            void c;
        }, { role: 'Admin', type: 'state transition', expected: 'Bound → HTTP 409; an unbound media course → HTTP 200/204.' }),

        getOk('TC-MAD-0020', `${AM}/transcripts`, 'admin', { path: `${AM}/transcripts?status=QUEUED`, expected: 'HTTP 200 transcripts filtered by status.' }),
        getOk('TC-MAD-0001', `${AM}/transcripts/[id]`, 'admin', { path: ({ s }) => `${AM}/transcripts/${s.transcriptId}`, expected: 'HTTP 200 transcript with segments.' }),
        t('TC-MAD-0006', 'PUT /api/admin/media/transcripts/[id] saves valid segments and rejects overlapping ones', async ({ s }) => {
            st(await req(`${AM}/transcripts/${s.transcriptId}`, { method: 'PUT', cookie: s.admin, body: { segments: [{ start: 0, end: 2, text: 'สวัสดี' }, { start: 2, end: 4, text: 'ครับ' }] } }), 200);
            st(await req(`${AM}/transcripts/${s.transcriptId}`, { method: 'PUT', cookie: s.admin, body: { segments: [{ start: 0, end: 3, text: 'a' }, { start: 2, end: 4, text: 'b' }] } }), 400);
            st(await req(`${AM}/transcripts/${s.transcriptId}`, { method: 'PUT', cookie: s.admin, body: { segments: [{ start: 0, end: 1, text: 'x'.repeat(501) }] } }), 400);
        }, { role: 'Admin', type: 'validation', expected: 'Sorted, non-overlapping → HTTP 200; overlap → HTTP 400; 501-character text → HTTP 400.' }),
        t('TC-MAD-0013', 'POST /api/admin/media/transcripts/[id]/retry is only allowed for a FAILED transcript', async ({ s }) => {
            const st0 = (await one('SELECT status FROM transcripts WHERE id=?', [s.transcriptId])).status;
            const r = await req(`${AM}/transcripts/${s.transcriptId}/retry`, { method: 'POST', cookie: s.admin, body: {} });
            if (st0 === 'FAILED') st(r, 200); else st(r, [400, 409], 'RETRY_NOT_ALLOWED');
        }, { role: 'Admin', type: 'state transition', expected: 'A non-FAILED transcript → HTTP 409 `RETRY_NOT_ALLOWED` (a FAILED one → HTTP 200 and QUEUED again).' }),

        idor('TC-MAD-0004', 'GET', `${AM}/transcripts/[transcriptId]`, { title: 'GET /api/admin/media/transcripts/[id] denies Other instructor' }),
        idor('TC-MAD-0010', 'PUT', `${AM}/transcripts/[transcriptId]`, { body: { segments: [] }, title: 'PUT /api/admin/media/transcripts/[id] denies Other instructor' }),
        idor('TC-MAD-0017', 'POST', `${AM}/transcripts/[transcriptId]/retry`, { title: 'POST /api/admin/media/transcripts/[id]/retry denies Other instructor' }),
        idor('TC-MAD-0026', 'GET', `${AM}/courses/[mcId]`, { title: 'GET /api/admin/media/courses/[id] denies Other instructor' }),
        idor('TC-MAD-0032', 'PUT', `${AM}/courses/[mcId]`, { body: { title: 'hijack' }, title: 'PUT /api/admin/media/courses/[id] denies Other instructor' }),
        idor('TC-MAD-0039', 'DELETE', `${AM}/courses/[mcId]`, { title: 'DELETE /api/admin/media/courses/[id] denies Other instructor' }),
        idor('TC-MAD-0101', 'GET', `${AM}/items/[id]`),
        idor('TC-MAD-0107', 'PUT', `${AM}/items/[id]`, { body: { title: 'hijack' } }),
        idor('TC-MAD-0114', 'DELETE', `${AM}/items/[id]`),
        idor('TC-MAD-0121', 'POST', `${AM}/items/[id]/toggle`, { body: { active: false } }),
        idor('TC-MAD-0128', 'PUT', `${AM}/courses/[mcId]/items`, { body: { mediaItemIds: [] }, title: 'PUT /api/admin/media/courses/[id]/items denies Other instructor' }),
        perm('TC-MAD-0002', 'GET', '/api/admin/media/transcripts/[id]', 'anonymous'),
        perm('TC-MAD-0003', 'GET', '/api/admin/media/transcripts/[id]', 'learner'),
        missing('TC-MAD-0005', 'GET', '/api/admin/media/transcripts/[id]', 'admin'),
        perm('TC-MAD-0008', 'PUT', '/api/admin/media/transcripts/[id]', 'anonymous'),
        perm('TC-MAD-0009', 'PUT', '/api/admin/media/transcripts/[id]', 'learner'),
        missing('TC-MAD-0011', 'PUT', '/api/admin/media/transcripts/[id]', 'admin'),
        perm('TC-MAD-0015', 'POST', '/api/admin/media/transcripts/[id]/retry', 'anonymous'),
        perm('TC-MAD-0016', 'POST', '/api/admin/media/transcripts/[id]/retry', 'learner'),
        missing('TC-MAD-0018', 'POST', '/api/admin/media/transcripts/[id]/retry', 'admin'),
        perm('TC-MAD-0021', 'GET', '/api/admin/media/transcripts', 'anonymous'),
        perm('TC-MAD-0022', 'GET', '/api/admin/media/transcripts', 'learner'),
        perm('TC-MAD-0024', 'GET', '/api/admin/media/courses/[id]', 'anonymous'),
        perm('TC-MAD-0025', 'GET', '/api/admin/media/courses/[id]', 'learner'),
        missing('TC-MAD-0027', 'GET', '/api/admin/media/courses/[id]', 'admin'),
        perm('TC-MAD-0030', 'PUT', '/api/admin/media/courses/[id]', 'anonymous'),
        perm('TC-MAD-0031', 'PUT', '/api/admin/media/courses/[id]', 'learner'),
        missing('TC-MAD-0033', 'PUT', '/api/admin/media/courses/[id]', 'admin'),
        perm('TC-MAD-0037', 'DELETE', '/api/admin/media/courses/[id]', 'anonymous'),
        perm('TC-MAD-0038', 'DELETE', '/api/admin/media/courses/[id]', 'learner'),
        missing('TC-MAD-0040', 'DELETE', '/api/admin/media/courses/[id]', 'admin'),
        perm('TC-MAD-0043', 'GET', '/api/admin/media/categories/[id]', 'anonymous'),
        perm('TC-MAD-0044', 'GET', '/api/admin/media/categories/[id]', 'learner'),
        perm('TC-MAD-0045', 'GET', '/api/admin/media/categories/[id]', 'otherInstructor'),
        missing('TC-MAD-0046', 'GET', '/api/admin/media/categories/[id]', 'admin'),
        perm('TC-MAD-0049', 'PUT', '/api/admin/media/categories/[id]', 'anonymous'),
        perm('TC-MAD-0050', 'PUT', '/api/admin/media/categories/[id]', 'learner'),
        perm('TC-MAD-0051', 'PUT', '/api/admin/media/categories/[id]', 'otherInstructor'),
        missing('TC-MAD-0052', 'PUT', '/api/admin/media/categories/[id]', 'admin', { body: { name: 'x' } }),
        perm('TC-MAD-0056', 'DELETE', '/api/admin/media/categories/[id]', 'anonymous'),
        perm('TC-MAD-0057', 'DELETE', '/api/admin/media/categories/[id]', 'learner'),
        perm('TC-MAD-0058', 'DELETE', '/api/admin/media/categories/[id]', 'otherInstructor'),
        missing('TC-MAD-0059', 'DELETE', '/api/admin/media/categories/[id]', 'admin'),
        perm('TC-MAD-0062', 'GET', '/api/admin/media/categories', 'anonymous'),
        perm('TC-MAD-0063', 'GET', '/api/admin/media/categories', 'learner'),
        perm('TC-MAD-0066', 'POST', '/api/admin/media/categories', 'anonymous'),
        perm('TC-MAD-0067', 'POST', '/api/admin/media/categories', 'learner'),
        perm('TC-MAD-0071', 'POST', '/api/admin/media/categories/reorder', 'anonymous'),
        perm('TC-MAD-0072', 'POST', '/api/admin/media/categories/reorder', 'learner'),
        perm('TC-MAD-0075', 'GET', '/api/admin/media/courses/picker', 'anonymous'),
        perm('TC-MAD-0076', 'GET', '/api/admin/media/courses/picker', 'learner'),
        perm('TC-MAD-0078', 'GET', '/api/admin/media/courses', 'anonymous'),
        perm('TC-MAD-0079', 'GET', '/api/admin/media/courses', 'learner'),
        perm('TC-MAD-0082', 'POST', '/api/admin/media/courses', 'anonymous'),
        perm('TC-MAD-0083', 'POST', '/api/admin/media/courses', 'learner'),
        perm('TC-MAD-0086', 'GET', '/api/admin/media/items', 'anonymous'),
        perm('TC-MAD-0087', 'GET', '/api/admin/media/items', 'learner'),
        perm('TC-MAD-0090', 'POST', '/api/admin/media/items', 'anonymous'),
        perm('TC-MAD-0091', 'POST', '/api/admin/media/items', 'learner'),
        perm('TC-MAD-0095', 'POST', '/api/admin/media/items/upload', 'anonymous'),
        perm('TC-MAD-0096', 'POST', '/api/admin/media/items/upload', 'learner'),
        perm('TC-MAD-0099', 'GET', '/api/admin/media/items/[id]', 'anonymous'),
        perm('TC-MAD-0100', 'GET', '/api/admin/media/items/[id]', 'learner'),
        missing('TC-MAD-0102', 'GET', '/api/admin/media/items/[id]', 'admin'),
        perm('TC-MAD-0105', 'PUT', '/api/admin/media/items/[id]', 'anonymous'),
        perm('TC-MAD-0106', 'PUT', '/api/admin/media/items/[id]', 'learner'),
        missing('TC-MAD-0108', 'PUT', '/api/admin/media/items/[id]', 'admin'),
        perm('TC-MAD-0112', 'DELETE', '/api/admin/media/items/[id]', 'anonymous'),
        perm('TC-MAD-0113', 'DELETE', '/api/admin/media/items/[id]', 'learner'),
        missing('TC-MAD-0115', 'DELETE', '/api/admin/media/items/[id]', 'admin'),
        perm('TC-MAD-0119', 'POST', '/api/admin/media/items/[id]/toggle', 'anonymous'),
        perm('TC-MAD-0120', 'POST', '/api/admin/media/items/[id]/toggle', 'learner'),
        missing('TC-MAD-0122', 'POST', '/api/admin/media/items/[id]/toggle', 'admin'),
        perm('TC-MAD-0126', 'PUT', '/api/admin/media/courses/[id]/items', 'anonymous'),
        perm('TC-MAD-0127', 'PUT', '/api/admin/media/courses/[id]/items', 'learner'),
        missing('TC-MAD-0129', 'PUT', '/api/admin/media/courses/[id]/items', 'admin'),
        pageRenders('TC-MAD-0131', '/admin-dashboard/media/transcripts', 'admin'),
        pageGate('TC-MAD-0132', '/admin-dashboard/media/transcripts', 'anonymous'),
        pageRenders('TC-MAD-0133', '/admin-dashboard/media', 'admin'),
        pageGate('TC-MAD-0134', '/admin-dashboard/media', 'anonymous'),
        pageRenders('TC-MAD-0135', '/admin-dashboard/media/courses', 'admin'),
        pageGate('TC-MAD-0136', '/admin-dashboard/media/courses', 'anonymous'),
        pageRenders('TC-MAD-0137', '/admin-dashboard/media/categories', 'admin'),
        pageGate('TC-MAD-0138', '/admin-dashboard/media/categories', 'anonymous'),
    ],
};
