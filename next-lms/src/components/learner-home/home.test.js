import {
    beginnerCourses,
    buildPath,
    buildRecommendations,
    buildTasks,
    latestCertificates,
    learningRows,
    pickContinue,
    pickPathRow,
    rowCardView,
} from './home';

const NOW = '2026-11-13T05:00:00.000Z';

const row = (over = {}) => ({
    id: 1,
    courseId: 50,
    title: 'Excel เพื่อการทำงาน',
    category: { id: 3, name: 'ทักษะสำนักงาน' },
    level: 'beginner',
    tab: 'learning',
    progress: 55,
    lessons: { total: 9, done: 3, next: { position: 4, title: 'IF ซ้อน' } },
    isMedia: false,
    coverUrl: null,
    estimatedMinutes: 90,
    round: { name: 'รอบที่ 2' },
    window: { start: null, end: '2026-12-28T00:00:00.000Z' },
    enrolledAt: '2026-11-01T00:00:00.000Z',
    lastActivityAt: '2026-11-12T00:00:00.000Z',
    certificate: null,
    ...over,
});

const card = (id, over = {}) => ({ id, title: `คอร์ส ${id}`, category: { id: 3, name: 'ทักษะสำนักงาน' }, level: 'beginner', free: true, coverUrl: null, estimatedMinutes: 30, enrollmentCount: id, ...over });

describe('continue hero', () => {
    test('most recent open learning course; skips expired and non-learning', () => {
        const rows = [
            row({ id: 1, courseId: 50, lastActivityAt: '2026-11-10T00:00:00.000Z' }),
            row({ id: 2, courseId: 52, lastActivityAt: '2026-11-12T00:00:00.000Z', window: { end: '2026-10-24T00:00:00.000Z' } }),
            row({ id: 3, courseId: 53, tab: 'completed', lastActivityAt: '2026-11-13T00:00:00.000Z' }),
        ];
        expect(pickContinue(rows, NOW).id).toBe(1);
        expect(pickContinue([rows[1], rows[2]], NOW)).toBeNull();
        expect(learningRows(rows, NOW).map((r) => r.id)).toEqual([1]);
    });

    test('learning card links to /learn or /play and shows clip n of total', () => {
        expect(rowCardView(row())).toMatchObject({ id: 50, href: '/courses/50/learn', progress: { percent: 55, done: 4, total: 9 } });
        expect(rowCardView(row({ isMedia: true, lessons: { total: 0, done: 0, next: null } }))).toMatchObject({ href: '/courses/50/play', progress: { percent: 55 } });
    });
});

describe('tasks', () => {
    test('every deadline still ahead and questionnaires, soonest first (product upcoming rule)', () => {
        const rows = [
            row({ id: 1, title: 'A', window: { end: '2026-11-19T00:00:00.000Z' } }),
            row({ id: 2, title: 'B', window: { end: '2026-12-11T00:00:00.000Z' } }),
            row({ id: 3, title: 'C', window: { end: '2027-02-01T00:00:00.000Z' } }),
            row({ id: 4, title: 'D', window: { end: '2026-11-01T00:00:00.000Z' } }),
            row({ id: 5, title: 'E', tab: 'completed', window: { end: '2026-11-15T00:00:00.000Z' } }),
        ];
        const pending = [
            { status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED', courseId: 53, courseName: 'PDPA' },
            { status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED', courseId: 53, courseName: 'PDPA' },
            { status: 'pending', reasonCode: 'OTHER', courseId: 54, courseName: 'X' },
        ];
        const tasks = buildTasks({ rows, pendingCertificates: pending, now: NOW });
        expect(tasks.total).toBe(4);
        expect(tasks.items.map((t) => [t.kind, t.course, t.daysLeft])).toEqual([
            ['roundEnds', 'A', 6],
            ['roundEnds', 'B', 28],
            ['roundEnds', 'C', 80],
            ['questionnaire', 'PDPA', null],
        ]);
        expect(tasks.items[3].href).toBe('/courses/53');
    });

    test('empty when nothing is due', () => {
        expect(buildTasks({ rows: [row({ window: { start: null, end: null } })], now: NOW })).toEqual({ items: [], total: 0 });
    });

    test('a window not open yet: its deadline links to the course page, never the player', () => {
        const rows = [row({ id: 7, courseId: 57, window: { start: '2026-11-20T00:00:00.000Z', end: '2026-12-20T00:00:00.000Z' } })];
        expect(buildTasks({ rows, now: NOW }).items[0].href).toBe('/courses/57');
        expect(pickContinue(rows, NOW)).toBeNull();
        expect(rowCardView(rows[0], NOW).href).toBe('/courses/57');
    });
});

describe('certificates', () => {
    test('issued only, newest first, card fields only', () => {
        const list = [
            { id: 1, status: 'issued', verifyCode: 'a', courseName: 'Old', issuedAt: '2026-10-01', enrollment: { userId: 9 } },
            { id: 2, status: 'issued', verifyCode: 'b', courseName: 'New', issuedAt: '2026-11-01', recipientName: 'มานี' },
            { id: null, status: 'pending', courseName: 'Wait', reasonCode: 'QUESTIONNAIRE_REQUIRED' },
            { id: 3, status: 'revoked', verifyCode: 'c', courseName: 'Gone', issuedAt: '2026-11-05' },
        ];
        expect(latestCertificates(list)).toEqual([
            { code: 'b', title: 'New', isPath: false, issuedAt: '2026-11-01' },
            { code: 'a', title: 'Old', isPath: false, issuedAt: '2026-10-01' },
        ]);
        expect(latestCertificates(null)).toEqual([]);
    });
});

describe('my path', () => {
    const path = { id: 1, title: 'เส้นทางสำนักงาน', hasCertificate: true, courses: [{ id: 46, title: 'Sheets' }, { id: 50, title: 'Excel' }, { id: 53, title: 'PDPA' }, { id: 54, title: 'Present' }] };

    test('done / learning / next and "ไปต่อ" to the course being learned', () => {
        const rows = [row({ courseId: 50, progress: 42 }), row({ id: 2, courseId: 53, tab: 'completed' }), row({ id: 3, courseId: 54, tab: 'cancelled' })];
        const result = buildPath({ path, rows, cardsById: new Map([[46, card(46, { title: 'Google Sheets', estimatedMinutes: 45 })]]) });
        expect(result.steps.map((s) => [s.id, s.status])).toEqual([[46, 'next'], [50, 'current'], [53, 'done'], [54, 'next']]);
        expect(result.steps[0]).toMatchObject({ title: 'Google Sheets', minutes: 45, href: '/courses/46' });
        expect(result.steps[1]).toMatchObject({ progress: 42, href: '/courses/50/learn' });
        expect(result).toMatchObject({ done: 1, total: 4, next: { href: '/courses/50/learn' }, href: '/paths/1', hasCertificate: true });
    });

    test('nothing learning: "ไปต่อ" goes to the first unfinished course; all done: no next', () => {
        expect(buildPath({ path, rows: [] }).next).toEqual({ href: '/courses/46' });
        const all = path.courses.map((c, i) => row({ id: i + 1, courseId: c.id, tab: 'completed' }));
        expect(buildPath({ path, rows: all }).next).toBeNull();
        expect(buildPath({ path: { ...path, courses: [] }, rows: [] })).toBeNull();
    });

    test('pickPathRow: in progress first, published only', () => {
        const rows = [
            { pathId: 9, status: 'in_progress', assignedAt: '2026-11-10' },
            { pathId: 1, status: 'completed', assignedAt: '2026-11-12' },
            { pathId: 2, status: 'in_progress', assignedAt: '2026-11-01' },
            { pathId: 3, status: 'cancelled', assignedAt: '2026-11-13' },
        ];
        expect(pickPathRow(rows, new Set([1, 2, 3]))).toMatchObject({ pathId: 2 });
        expect(pickPathRow(rows, new Set([3]))).toBeNull();
    });
});

describe('recommendations', () => {
    test('path courses, then same category as finished / learning courses, then popular; never owned', () => {
        const cards = [card(46), card(50), card(60, { category: { id: 7, name: 'กฎหมาย' }, enrollmentCount: 99 }), card(61, { category: { id: 5, name: 'บริการ' } }), card(62)];
        const rows = [
            row({ courseId: 50, category: { id: 3 } }),
            row({ id: 2, courseId: 53, title: 'PDPA', tab: 'completed', category: { id: 7 } }),
        ];
        const path = { title: 'เส้นทาง', steps: [{ id: 46, status: 'next', enrolled: false }, { id: 50, status: 'current', enrolled: true }] };
        const picked = buildRecommendations({ cards, rows, path });
        expect(picked.map((p) => [p.card.id, p.reason.kind])).toEqual([[46, 'path'], [60, 'completed'], [62, 'learning'], [61, 'popular']]);
        expect(picked.some((p) => p.card.id === 50)).toBe(false);
    });

    test('beginner courses fall back to the most popular', () => {
        expect(beginnerCourses([card(1, { level: 'advanced' }), card(2, { level: 'all' }), card(3)]).map((c) => c.id)).toEqual([3, 2]);
        expect(beginnerCourses([card(1, { level: 'advanced' }), card(2, { level: 'intermediate' })]).map((c) => c.id)).toEqual([2, 1]);
    });
});
