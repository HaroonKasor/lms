import { headerSafeTitle } from './api';
import {
    countMatches,
    courseBody,
    emptyCourseForm,
    emptyMediaForm,
    formatDuration,
    formFromItem,
    formatTimestamp,
    mediaErrorText,
    mediaPayload,
    move,
    parseTimestamp,
    parseYouTubeId,
    replaceAll,
    replaceNext,
    segmentsToRows,
    thumbnailOf,
    validateCourseForm,
    validateMediaForm,
    validateSegmentRows,
} from './model';

describe('YouTube ids', () => {
    test('accepts ids and the usual URLs, rejects the rest', () => {
        expect(parseYouTubeId('M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
        expect(parseYouTubeId(' https://youtu.be/M7lc1UVf-VE?t=3 ')).toBe('M7lc1UVf-VE');
        expect(parseYouTubeId('https://www.youtube.com/watch?v=M7lc1UVf-VE&list=x')).toBe('M7lc1UVf-VE');
        expect(parseYouTubeId('https://m.youtube.com/shorts/M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
        expect(parseYouTubeId('https://www.youtube.com/embed/M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
        expect(parseYouTubeId('https://evil.example/watch?v=M7lc1UVf-VE')).toBeNull();
        expect(parseYouTubeId('https://notyoutube.com/watch?v=M7lc1UVf-VE')).toBeNull();
        expect(parseYouTubeId('short')).toBeNull();
        expect(parseYouTubeId('javascript:alert(1)')).toBeNull();
    });

    test('thumbnails use uploaded images or the YouTube still', () => {
        expect(thumbnailOf({ thumbnailPath: '/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.png', type: 'MP4' })).toBe('/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.png');
        expect(thumbnailOf({ thumbnailPath: '//evil.example/x.png', type: 'MP4' })).toBeNull();
        expect(thumbnailOf({ type: 'YOUTUBE', youtubeId: 'M7lc1UVf-VE' })).toBe('https://i.ytimg.com/vi/M7lc1UVf-VE/mqdefault.jpg');
        expect(thumbnailOf({ type: 'YOUTUBE', youtubeId: '"><x' })).toBeNull();
        expect(thumbnailOf({ type: 'MP4' })).toBeNull();
    });
});

describe('times', () => {
    test('format and parse round-trip', () => {
        expect(formatDuration(522)).toBe('08:42');
        expect(formatDuration(3867)).toBe('1:04:27');
        expect(formatTimestamp(12.5)).toBe('00:12.5');
        expect(parseTimestamp('08:42')).toBe(522);
        expect(parseTimestamp('1:04:27')).toBe(3867);
        expect(parseTimestamp('00:12.5')).toBe(12.5);
        expect(parseTimestamp('75')).toBe(75);
        expect(parseTimestamp('01:75')).toBeNull();
        expect(parseTimestamp('abc')).toBeNull();
        expect(parseTimestamp('')).toBeNull();
    });
});

describe('transcript segment validation (mirrors validateSegments)', () => {
    const rows = (list) => list.map(([start, end, text], i) => ({ key: `k${i}`, start, end, text }));

    test('valid rows become numeric segments in order', () => {
        const result = validateSegmentRows(rows([['00:00', '00:18', ' สวัสดี '], ['00:18', '00:46', 'ต่อ']]));
        expect(result.errors).toEqual({});
        expect(result.segments).toEqual([{ start: 0, end: 18, text: 'สวัสดี' }, { start: 18, end: 46, text: 'ต่อ' }]);
    });

    test('end must come after start', () => {
        expect(validateSegmentRows(rows([['00:20', '00:10', 'x']])).errors).toEqual({ 0: { end: 'เวลาจบต้องหลังเวลาเริ่ม' } });
        expect(validateSegmentRows(rows([['00:10', '00:10', 'x']])).errors[0].end).toBeTruthy();
    });

    test('a line may not start before the previous one ends (no overlaps)', () => {
        const { errors } = validateSegmentRows(rows([['00:00', '00:30', 'a'], ['00:20', '00:40', 'b']]));
        expect(errors).toEqual({ 1: { start: 'เวลาเริ่มต้องไม่ก่อนเวลาจบของบรรทัดก่อนหน้า' } });
    });

    test('bad times and empty or long text are caught per field', () => {
        const { errors } = validateSegmentRows(rows([['x', '00:05', ''], ['00:06', '00:07', 'y'.repeat(501)]]));
        expect(errors[0]).toEqual({ start: 'ใส่เวลาเป็น นาที:วินาที', text: 'กรอกข้อความ 1–500 ตัวอักษร' });
        expect(errors[1]).toEqual({ text: 'กรอกข้อความ 1–500 ตัวอักษร' });
    });

    test('segments → rows keep tenths', () => {
        expect(segmentsToRows([{ start: 1.5, end: 3, text: 'ก' }])).toEqual([{ key: 's0', start: '00:01.5', end: '00:03', text: 'ก' }]);
    });

    test('find and replace is literal and counts every match', () => {
        const list = rows([['00:00', '00:01', 'ถังดับเพลิง ถังดับเพลิง'], ['00:01', '00:02', 'ไม่มี'], ['00:02', '00:03', 'ถังดับเพลิง']]);
        expect(countMatches(list, 'ถังดับเพลิง')).toBe(3);
        expect(countMatches(list, '.*')).toBe(0);
        expect(replaceAll(list, 'ถังดับเพลิง', 'ถัง').map((r) => r.text)).toEqual(['ถัง ถัง', 'ไม่มี', 'ถัง']);
        const next = replaceNext(list, 'ถังดับเพลิง', 'X', 1);
        expect(next.at).toBe(2);
        expect(next.rows[2].text).toBe('X');
        expect(replaceNext(list, 'zzz', 'X')).toBeNull();
    });
});

describe('ordering', () => {
    test('move swaps neighbours and ignores the ends', () => {
        expect(move(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
        expect(move(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
        const same = ['a', 'b'];
        expect(move(same, 0, -1)).toBe(same);
        expect(move(same, 1, 1)).toBe(same);
    });
});

describe('media form', () => {
    test('validation by type', () => {
        const base = { ...emptyMediaForm(), title: 'วิดีโอ' };
        expect(validateMediaForm({ ...base, youtube: 'nope' }, { isNew: true })).toEqual({ youtube: 'ลิงก์หรือรหัส YouTube ไม่ถูกต้อง' });
        expect(validateMediaForm({ ...base, type: 'MP4' }, { isNew: true, file: null })).toEqual({ file: 'เลือกไฟล์วิดีโอ .mp4' });
        expect(validateMediaForm({ ...base, title: ' ', youtube: 'M7lc1UVf-VE' }, { isNew: true })).toEqual({ title: 'กรอกชื่อสื่อ' });
        expect(validateMediaForm({ ...base, duration: '9:99' })).toEqual({ duration: 'ใส่ความยาวเป็น นาที:วินาที เช่น 08:42' });
        expect(validateMediaForm({ ...base, unlimited: false, from: '2026-12-01', to: '2026-11-01' })).toEqual({ window: 'วันหมดอายุต้องไม่ก่อนวันเริ่ม' });
    });

    test('payload trims, maps the category and only sends dates that are set', () => {
        const form = { ...emptyMediaForm(), title: ' ก ', description: '  ', tags: ['HR'], categoryId: '6', duration: '08:42', unlimited: false, from: '2026-11-01', to: null };
        const body = mediaPayload(form);
        expect(body).toMatchObject({ title: 'ก', description: null, tags: ['HR'], active: true, categoryId: 6, durationSec: 522 });
        expect(body.availableFrom).toEqual(new Date(2026, 10, 1).toISOString());
        expect('availableUntil' in body).toBe(false);
        expect(mediaPayload({ ...form, categoryId: '' }).categoryId).toBeNull();
    });

    test('an edit sends back the stored category (the PUT would null a missing one)', () => {
        const form = formFromItem({ title: 'ก', type: 'YOUTUBE', youtubeId: 'M7lc1UVf-VE', categoryId: 6, tags: ['x', 1], durationSec: 200, active: false });
        expect(mediaPayload(form)).toMatchObject({ categoryId: 6, tags: ['x'], active: false, durationSec: 200 });
    });

    test('upload header title is ASCII only', () => {
        expect(headerSafeTitle('แนะนำ HR 2569', 'x.mp4')).toBe('HR 2569');
        expect(headerSafeTitle('ภาษาไทยล้วน', 'วิดีโอ.mp4')).toBe('video');
        expect(headerSafeTitle('', 'intro-clip.MP4')).toBe('intro-clip');
    });

    test('API errors become Thai and never echo provider text', () => {
        expect(mediaErrorText({ status: 409, error: { code: 'MEDIA_IN_USE', message: 'Media item is used by a media course' } })).toBe('สื่อนี้ใช้อยู่ในคอร์สสื่อ นำออกจากคอร์สก่อนจึงจะลบได้');
        expect(mediaErrorText({ status: 400, error: { code: 'WHATEVER', message: 'Gemini quota exceeded: key abc' } })).toBe('ทำรายการไม่สำเร็จ ลองอีกครั้ง');
        expect(mediaErrorText({ status: 403, error: { code: 'FORBIDDEN', message: 'คุณไม่มีสิทธิ์' } })).toBe('คุณจัดการได้เฉพาะสื่อที่คุณสร้าง');
    });
});

describe('media course form', () => {
    test('percent completion needs 1–100', () => {
        const base = { ...emptyCourseForm(), title: 'คอร์ส' };
        expect(validateCourseForm({ ...base, completionMode: 'PERCENT', completionPercent: '0' })).toEqual({ completionPercent: 'ใส่เปอร์เซ็นต์ 1–100' });
        expect(validateCourseForm({ ...base, completionMode: 'PERCENT', completionPercent: '101' })).toEqual({ completionPercent: 'ใส่เปอร์เซ็นต์ 1–100' });
        expect(validateCourseForm({ ...base, completionMode: 'PERCENT', completionPercent: '80' })).toEqual({});
        expect(validateCourseForm({ ...emptyCourseForm() })).toEqual({ title: 'กรอกชื่อคอร์ส 1–120 ตัวอักษร' });
    });

    test('body carries seek policy and completion; an instructor keeps the stored category', () => {
        const form = { ...emptyCourseForm(), title: 'ก', completionMode: 'PERCENT', completionPercent: '80', seekPolicy: 'FREE', categoryId: '9' };
        expect(courseBody(form)).toMatchObject({ title: 'ก', seekPolicy: 'FREE', completionMode: 'PERCENT', completionPercent: 80, categoryId: 9, learningStart: null, learningEnd: null });
        expect(courseBody(form, { withCategory: false, categoryId: 4 }).categoryId).toBe(4);
        expect(courseBody({ ...form, completionMode: 'ALL_ITEMS' }).completionPercent).toBeNull();
    });
});

test.each([
    '/api/auth/logout',
    '/api/anything',
    'https://evil.example/pixel.gif',
    '//evil',
    '/uploads/../x',
    '/api/uploads/image?file=%2e%2e.png',
    '/api/uploads/image?file=folder\\x.png',
    '/api/uploads/image?file=x.png&other=1',
    '/api/uploads/image?file=x.png#fragment',
    '/api/uploads/image?file=x.svg',
    '/api/uploads/image?file=x.png\n',
    '/images/course.png',
    null,
    '',
])('legacy cover %j renders no image', (thumbnailPath) => {
    expect(thumbnailOf({ thumbnailPath })).toBeNull();
});
