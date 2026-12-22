/**
 * @jest-environment node
 */
// loadPlayerPage: the server-side access decision, and the allow-list that
// keeps storage paths, author ids and transcript errors out of the browser.

const mockSession = jest.fn();
const mockLoadCourse = jest.fn();
const mockPlayer = jest.fn();
const mockEnrollments = jest.fn();

jest.mock('next/headers', () => ({
    cookies: jest.fn(async () => ({})),
    headers: jest.fn(async () => new Map([['cookie', 'session=abc']])),
}));
jest.mock('next/server', () => ({
    NextRequest: class {
        constructor(url, init) {
            this.url = url;
            this.headers = init?.headers;
        }
    },
}));
jest.mock('@/lib/server/auth', () => ({ getCookieStoreSession: (...args) => mockSession(...args) }));
jest.mock('@/components/course-detail/data', () => ({ loadCourse: (...args) => mockLoadCourse(...args) }));
jest.mock('@/app/api/media-courses/[id]/player/route', () => ({ GET: (...args) => mockPlayer(...args) }));
jest.mock('@/app/api/enrollments/route', () => ({ GET: (...args) => mockEnrollments(...args) }));
const mockCompanions = jest.fn(async () => ({ packages: [{ id: 3, title: 'แพ็กเกจ', pageCount: 8 }], books: [] }));
jest.mock('./companions', () => ({ loadCompanions: (...args) => mockCompanions(...args) }));

const { loadPlayerPage, sanitizePlayer } = require('./data');

const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

const apiItem = {
    id: 6,
    sortOrder: 1,
    mediaItem: {
        id: 6,
        title: 'สื่อสารในที่ทำงาน',
        type: 'YOUTUBE',
        youtubeId: 'M7lc1UVf-VE',
        filePath: 'secret/storage/path.mp4',
        createdById: 37,
        durationSec: 240,
        thumbnailPath: '/images/course.png',
        transcript: { lastError: 'provider exploded: key=sk-123', segments: [] },
    },
    progress: { id: 5, userId: 38, maxPositionSec: 120, completed: false },
    transcript: { status: 'DONE', language: 'th', segments: [{ start: 0, end: 18, text: 'สวัสดี' }] },
    isNext: false,
};

beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ uid: 38, role: 'learner', isAdmin: false });
    mockLoadCourse.mockResolvedValue({ status: 'ok', course: { id: 54, title: 'การนำเสนอ', mediaCourseId: 6 } });
    mockEnrollments.mockResolvedValue(response(200, [{ courseId: 54, status: 'in_progress' }]));
    mockPlayer.mockResolvedValue(response(200, { noSkip: true, seekPolicy: 'NO_SKIP_UNWATCHED', items: [apiItem], resume: { mediaCourseItemId: 6, positionSec: 120 } }));
});

describe('sanitizePlayer', () => {
    it('keeps only what the player renders', () => {
        const out = sanitizePlayer({ noSkip: true, items: [apiItem], resume: { mediaCourseItemId: 6, positionSec: 120 } });
        const text = JSON.stringify(out);
        expect(text).not.toContain('secret/storage');
        expect(text).not.toContain('sk-123');
        expect(text).not.toContain('createdById');
        expect(text).not.toContain('userId');
        expect(out.items[0]).toEqual({
            key: 6,
            mediaItemId: 6,
            title: 'สื่อสารในที่ทำงาน',
            type: 'YOUTUBE',
            youtubeId: 'M7lc1UVf-VE',
            durationSec: 240,
            posterUrl: '/images/course.png',
            maxPositionSec: 120,
            completed: false,
            transcript: { status: 'DONE', segments: [{ start: 0, end: 18, text: 'สวัสดี' }] },
        });
        expect(out.resume).toEqual({ key: 6, positionSec: 120 });
    });

    it('marks a bad YouTube id or unknown type as unsupported and drops invalid rows', () => {
        const out = sanitizePlayer({
            items: [
                { ...apiItem, mediaItem: { ...apiItem.mediaItem, youtubeId: '"><script>' } },
                { ...apiItem, id: 7, mediaItem: { ...apiItem.mediaItem, id: 7, type: 'PDF' } },
                { ...apiItem, id: 'x' },
            ],
            resume: { mediaCourseItemId: 999 },
        });
        expect(out.items.map((item) => [item.type, item.youtubeId])).toEqual([['UNSUPPORTED', null], ['UNSUPPORTED', null]]);
        expect(out.resume).toBeNull();
        expect(out.noSkip).toBe(false);
    });

    it.each(['https://evil.example/x.png', '//evil.example/x.png', '/a/../../etc', 'javascript:alert(1)', '/x.png"onerror'])('rejects poster %p', (thumbnailPath) => {
        const out = sanitizePlayer({ items: [{ ...apiItem, mediaItem: { ...apiItem.mediaItem, thumbnailPath } }] });
        expect(out.items[0].posterUrl).toBeNull();
    });

    it('hides segments unless the transcript is DONE', () => {
        const out = sanitizePlayer({ items: [{ ...apiItem, transcript: { status: 'FAILED', segments: [{ start: 0, end: 1, text: 'x' }] } }] });
        expect(out.items[0].transcript).toEqual({ status: 'FAILED', segments: [] });
    });
});

describe('loadPlayerPage', () => {
    it('signed out', async () => {
        mockSession.mockResolvedValue(null);
        await expect(loadPlayerPage(54)).resolves.toEqual({ status: 'unauthenticated' });
        expect(mockLoadCourse).not.toHaveBeenCalled();
    });

    it('unknown course', async () => {
        mockLoadCourse.mockResolvedValue({ status: 'notFound' });
        await expect(loadPlayerPage(54)).resolves.toEqual({ status: 'notFound' });
    });

    it('a course without a media course', async () => {
        mockLoadCourse.mockResolvedValue({ status: 'ok', course: { id: 46, title: 'x', mediaCourseId: null } });
        await expect(loadPlayerPage(46)).resolves.toEqual({ status: 'notMedia' });
        expect(mockPlayer).not.toHaveBeenCalled();
    });

    it('the player API decides access for THIS course (no separate enrolment read)', async () => {
        await loadPlayerPage(54);
        expect(mockEnrollments).not.toHaveBeenCalled();
        expect(mockPlayer.mock.calls[0][0].url).toBe('http://player.internal/api/media-courses/6/player?courseId=54');
    });

    it.each([
        ['PENDING_APPROVAL', 'การลงทะเบียนยังรอการอนุมัติ'],
        ['LEARN_WINDOW_NOT_STARTED', 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้'],
        ['LEARN_WINDOW_EXPIRED', 'หมดช่วงเวลาเรียนของรอบนี้แล้ว'],
    ])('403 %s → blocked with the backend message', async (code, message) => {
        mockPlayer.mockResolvedValue(response(403, { error: { code, message } }));
        await expect(loadPlayerPage(54)).resolves.toEqual({
            status: 'blocked', code, message, course: { id: 54, title: 'การนำเสนอ', mediaCourseId: 6 },
        });
    });

    it.each([
        [403, { error: { code: 'FORBIDDEN' } }, 'notEnrolled'],
        [403, { error: { code: 'NOT_AVAILABLE' } }, 'notAvailable'],
        [404, { error: { code: 'NOT_FOUND' } }, 'notFound'],
        [401, { error: 'Unauthorized' }, 'unauthenticated'],
        [500, null, 'error'],
    ])('player API %i %j → %s', async (status, body, expected) => {
        mockPlayer.mockResolvedValue(response(status, body));
        await expect(loadPlayerPage(54)).resolves.toEqual({ status: expected });
    });

    it('ok: passes the viewer cookie in-process and returns the sanitized payload', async () => {
        const out = await loadPlayerPage(54);
        expect(out.status).toBe('ok');
        expect(out.course).toEqual({ id: 54, title: 'การนำเสนอ', mediaCourseId: 6 });
        const [request, context] = mockPlayer.mock.calls[0];
        expect(request.url).toBe('http://player.internal/api/media-courses/6/player?courseId=54');
        expect(request.headers).toEqual({ cookie: 'session=abc' });
        await expect(context.params).resolves.toEqual({ id: '6' });
        expect(JSON.stringify(out)).not.toContain('secret/storage');
        // Companions come from GET /api/courses/:id/companions with the same cookie.
        expect(mockCompanions).toHaveBeenCalledWith(54, 'session=abc');
        expect(out.companions).toEqual({ packages: [{ id: 3, title: 'แพ็กเกจ', pageCount: 8 }], books: [] });
    });

    it('a thrown error becomes a retryable error page', async () => {
        mockPlayer.mockRejectedValue(new Error('db down'));
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        await expect(loadPlayerPage(54)).resolves.toEqual({ status: 'error' });
        spy.mockRestore();
    });
});
