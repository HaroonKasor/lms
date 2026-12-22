import {
    DEFAULT_SORT,
    DEFAULT_TAB,
    continueHref,
    countByTab,
    lessonsOf,
    parseSort,
    parseTab,
    rowActions,
    sortRows,
    tabOf,
    toCourseRow,
} from './rows';
import { cancelFailure } from './cancel';
import { daysUntil, relativeDay, thaiDate, thaiRange } from './dates';

const NOW = '2026-11-13T05:00:00.000Z';

function enrollment(over = {}) {
    return {
        id: 46,
        courseId: 50,
        cohort_id: 7,
        status: 'LEARNING',
        progress: 55,
        enrolledAt: '2026-11-01T03:00:00.000Z',
        startedAt: '2026-11-02T03:00:00.000Z',
        lastActivityAt: '2026-11-13T02:42:00.000Z',
        learningStartAt: '2026-11-06T22:04:50.000Z',
        learningEndAt: '2026-12-28T22:04:50.000Z',
        learner: { userId: 9, email: 'learner@example.test', fullName: 'มานี' },
        organization_users: { users: { email: 'learner@example.test' } },
        section: { asset: { storagePath: '/secret/path.mp4' } },
        course: {
            name: 'Excel เพื่อการทำงาน',
            category: 'ทักษะสำนักงาน',
            categoryId: 3,
            certificate: true,
            sections: [
                { id: 2, title: 'บทที่ 2', orderNo: 2, isActive: true },
                { id: 1, title: 'บทที่ 1', orderNo: 1, isActive: true },
                { id: 3, title: 'ปิดอยู่', orderNo: 3, isActive: false },
            ],
        },
        learning_progress: [{ sectionId: 1, status: 'completed', progressPercent: 100 }],
        certificate: null,
        // Extra fields per item (docs/specs/phase2-learner.md)
        roundName: 'รอบที่ 2',
        coverUrl: '/uploads/excel.png',
        mediaCourseId: null,
        level: 'beginner',
        estimatedMinutes: 90,
        media: null,
        ...over,
    };
}


describe('query params', () => {
    test('tab accepts only the four tabs, case-insensitive', () => {
        expect(parseTab('completed')).toBe('completed');
        expect(parseTab('PENDING')).toBe('pending');
        expect(parseTab(['cancelled', 'learning'])).toBe('cancelled');
        for (const bad of [undefined, '', 'all', '<script>', '1 OR 1=1', 'learning\u0000', 'x'.repeat(5000)]) expect(parseTab(bad)).toBe(DEFAULT_TAB);
    });

    test('sort accepts only known sorts', () => {
        expect(parseSort('title')).toBe('title');
        expect(parseSort('ending')).toBe('ending');
        expect(parseSort('__proto__')).toBe(DEFAULT_SORT);
        expect(parseSort(null)).toBe(DEFAULT_SORT);
    });
});

describe('status → tab', () => {
    test.each([
        ['APPROVED', 'learning'],
        ['LEARNING', 'learning'],
        ['COMPLETED', 'completed'],
        ['PENDING', 'pending'],
        ['CANCELLED', 'cancelled'],
        ['FAILED', 'cancelled'],
        ['REJECTED', 'cancelled'],
        ['something-new', 'learning'],
    ])('%s → %s', (status, tab) => expect(tabOf(status)).toBe(tab));
});

describe('toCourseRow', () => {
    test('picks only display fields (no learner, email or asset paths)', () => {
        const row = toCourseRow(enrollment(), new Map());
        const text = JSON.stringify(row);
        expect(text).not.toContain('example.test');
        expect(text).not.toContain('secret');
        expect(row).not.toHaveProperty('learner');
        expect(row).toMatchObject({
            id: 46,
            courseId: 50,
            title: 'Excel เพื่อการทำงาน',
            tab: 'learning',
            progress: 55,
            coverUrl: '/uploads/excel.png',
            round: { name: 'รอบที่ 2' },
            window: { start: '2026-11-06T22:04:50.000Z', end: '2026-12-28T22:04:50.000Z' },
            category: { id: 3, name: 'ทักษะสำนักงาน' },
        });
    });

    test('lessons: active sections in order, next = first unfinished', () => {
        expect(lessonsOf(enrollment(), 'learning')).toEqual({ total: 2, done: 1, next: { position: 2, title: 'บทที่ 2' } });
        expect(lessonsOf(enrollment(), 'completed')).toEqual({ total: 2, done: 2, next: null });
        expect(lessonsOf(enrollment({ course: { sections: [] } }), 'learning')).toEqual({ total: 0, done: 0, next: null });
    });

    test('no learning window on the enrolment → no dates (never invented)', () => {
        const row = toCourseRow(enrollment({ learningStartAt: null, learningEndAt: null }));
        expect(row.window).toEqual({ start: null, end: null });
    });

    test('media courses: clips from media{clipsDone, clipsTotal}', () => {
        const media = { mediaCourseId: 6, media: { clipsDone: 1, clipsTotal: 2 } };
        expect(toCourseRow(enrollment(media))).toMatchObject({ isMedia: true, mediaCourseId: 6, lessons: { total: 2, done: 1, next: null } });
        expect(toCourseRow(enrollment({ ...media, status: 'COMPLETED' })).lessons).toEqual({ total: 2, done: 2, next: null });
        expect(toCourseRow(enrollment({ ...media, media: null })).lessons).toEqual({ total: 0, done: 0, next: null });
    });

    test('SUSPENDED: inactive tab, no เรียนต่อ, only the course page', () => {
        const row = toCourseRow(enrollment({ status: 'SUSPENDED' }));
        expect(row).toMatchObject({ tab: 'cancelled', status: 'SUSPENDED', progress: 0 });
        expect(rowActions(row, NOW)).toEqual({ primary: { kind: 'course' }, menu: [] });
    });

    test('pending / cancelled rows show no progress; issued certificate is kept', () => {
        expect(toCourseRow(enrollment({ status: 'PENDING' })).progress).toBe(0);
        expect(toCourseRow(enrollment({ status: 'CANCELLED' })).progress).toBe(0);
        const done = toCourseRow(enrollment({ status: 'COMPLETED', certificate: { status: 'ISSUED', verifyCode: 'cert_abc', issuedAt: NOW } }));
        expect(done.progress).toBe(100);
        expect(done.certificate).toEqual({ code: 'cert_abc', issuedAt: NOW });
        expect(toCourseRow(enrollment({ status: 'COMPLETED', certificate: { status: 'REVOKED', verifyCode: 'x' } })).certificate).toBeNull();
    });

    test('rejects rows without valid ids', () => {
        expect(toCourseRow(enrollment({ id: 0 }))).toBeNull();
        expect(toCourseRow(enrollment({ courseId: 'abc', course: { name: 'x' } }))).toBeNull();
    });
});

describe('continue link', () => {
    test('section courses go to /learn, media courses to /play', () => {
        expect(continueHref(toCourseRow(enrollment()))).toBe('/courses/50/learn');
        expect(continueHref(toCourseRow(enrollment({ mediaCourseId: 6 })))).toBe('/courses/50/play');
    });
});

describe('sorting and counts', () => {
    const rows = [
        { id: 1, tab: 'learning', title: 'ข', enrolledAt: '2026-10-01', lastActivityAt: '2026-11-10', window: { end: '2026-12-30' } },
        { id: 2, tab: 'learning', title: 'ก', enrolledAt: '2026-11-01', lastActivityAt: '2026-11-12', window: { end: null } },
        { id: 3, tab: 'completed', title: 'ค', enrolledAt: '2026-09-01', lastActivityAt: null, window: { end: '2026-11-20' } },
    ];
    test('recent / enrolled / title / ending', () => {
        expect(sortRows(rows, 'recent').map((r) => r.id)).toEqual([2, 1, 3]);
        expect(sortRows(rows, 'enrolled').map((r) => r.id)).toEqual([2, 1, 3]);
        expect(sortRows(rows, 'title').map((r) => r.id)).toEqual([2, 1, 3]);
        expect(sortRows(rows, 'ending').map((r) => r.id)).toEqual([3, 1, 2]);
    });
    test('counts every tab, zero included', () => {
        expect(countByTab(rows)).toEqual({ learning: 2, completed: 1, pending: 0, cancelled: 0 });
    });
});

describe('row actions per status', () => {
    const base = toCourseRow(enrollment());
    test('learning: continue + menu with cancel', () => {
        expect(rowActions(base, NOW)).toEqual({ primary: { kind: 'continue' }, menu: ['course', 'results', 'separator', 'cancel'] });
    });
    test('learning with a closed window: no continue button', () => {
        const expired = { ...base, window: { start: null, end: '2026-10-24T00:00:00.000Z' } };
        expect(rowActions(expired, NOW).primary).toEqual({ kind: 'course' });
    });
    test('completed: certificate button, no cancel', () => {
        expect(rowActions({ ...base, tab: 'completed', certificate: { code: 'c' } }, NOW)).toEqual({ primary: { kind: 'certificate' }, menu: ['rewatch', 'course', 'results'] });
        expect(rowActions({ ...base, tab: 'completed', certificate: null }, NOW)).toEqual({ primary: { kind: 'course' }, menu: ['rewatch', 'results'] });
    });
    test('learning, window not open yet: a disabled start date instead of continue', () => {
        const row = { ...base, tab: 'learning', window: { start: '2099-01-01T00:00:00.000Z', end: null } };
        expect(rowActions(row, NOW).primary).toEqual({ kind: 'notStarted', date: '2099-01-01T00:00:00.000Z' });
    });
    test('pending: withdraw only; cancelled: course link only', () => {
        expect(rowActions({ ...base, tab: 'pending' }, NOW)).toEqual({ primary: { kind: 'withdraw' }, menu: [] });
        expect(rowActions({ ...base, tab: 'cancelled' }, NOW)).toEqual({ primary: { kind: 'course' }, menu: [] });
    });
});

describe('cancel errors', () => {
    test.each([
        [{ status: 401, error: { code: 'UNAUTHORIZED' } }, 'เซสชันหมดอายุ เข้าสู่ระบบใหม่แล้วลองอีกครั้ง', false],
        [{ status: 403, error: { code: 'FORBIDDEN', message: 'คุณไม่มีสิทธิ์…' } }, 'บัญชีนี้ยกเลิกการลงทะเบียนนี้ไม่ได้', false],
        [{ status: 404, error: { code: 'ENROLLMENT_NOT_FOUND', message: 'ไม่พบการลงทะเบียน' } }, 'ไม่พบการลงทะเบียนนี้ รีเฟรชหน้าแล้วลองใหม่', true],
        [{ status: 429, error: { code: 'RATE_LIMITED', message: 'ส่งคำขอถี่เกินไป' } }, 'ส่งคำขอถี่เกินไป', false],
        [{ status: 0, error: { code: 'NETWORK_ERROR', message: 'เชื่อมต่อไม่ได้' } }, 'เชื่อมต่อไม่ได้', false],
        [{ status: 500, error: null }, 'ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง', false],
    ])('%j', (result, message, refresh) => {
        expect(cancelFailure(result)).toEqual({ message, refresh });
    });
});

describe('Thai dates (Asia/Bangkok)', () => {
    test('date and range', () => {
        expect(thaiDate('2026-12-15T00:00:00.000Z')).toBe('15 ธ.ค. 2569');
        expect(thaiDate('2026-12-14T18:00:00.000Z')).toBe('15 ธ.ค. 2569'); // 01:00 in Bangkok
        expect(thaiRange('2026-11-10T00:00:00.000Z', '2026-12-15T00:00:00.000Z')).toBe('10 พ.ย. – 15 ธ.ค. 2569');
        expect(thaiRange('2026-12-10T00:00:00.000Z', '2027-01-15T00:00:00.000Z')).toBe('10 ธ.ค. 2569 – 15 ม.ค. 2570');
        expect(thaiRange(null, '2026-12-15T00:00:00.000Z')).toBe('15 ธ.ค. 2569');
        expect(thaiDate('not a date')).toBe('');
    });
    test('relative day', () => {
        expect(relativeDay('2026-11-13T02:42:00.000Z', NOW)).toBe('วันนี้ 09:42');
        expect(relativeDay('2026-11-12T02:00:00.000Z', NOW)).toBe('เมื่อวาน');
        expect(relativeDay('2026-11-10T02:00:00.000Z', NOW)).toBe('3 วันที่แล้ว');
        expect(relativeDay('2026-11-05T02:00:00.000Z', NOW)).toBe('1 สัปดาห์ที่แล้ว');
        expect(relativeDay('2026-09-01T02:00:00.000Z', NOW)).toBe('1 ก.ย. 2569');
        expect(daysUntil('2026-11-19T02:00:00.000Z', NOW)).toBe(6);
    });
});
