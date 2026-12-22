/**
 * @jest-environment node
 */
// The player's companions now come from GET /api/courses/:id/companions,
// called in-process with the viewer's cookie (no database access in the
// player). The body is reduced to an allow-list; failures never break the player.

const mockRoute = jest.fn();
jest.mock('next/server', () => ({
    NextRequest: class {
        constructor(url, init) {
            this.url = url;
            this.headers = init?.headers;
        }
    },
}));
jest.mock('@/app/api/courses/[id]/companions/route', () => ({ GET: (...args) => mockRoute(...args) }));

const { loadCompanions, sanitizeCompanions } = require('./companions');
const { clipsAnchor, lessonRows } = require('./lessonOrder');

const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const BODY = {
    courseId: 46,
    preview: false,
    packages: [{ id: 5, title: 'บทเรียน', pageCount: 3, sectionId: 460, order: 2, progress: { currentPage: 2, completed: false, score: 50 }, publishedSnapshot: { secret: true } }],
    books: [
        { id: 9, title: 'คู่มือ', pageCount: 12, sectionId: 461, order: 3, progress: { lastPage: 12, completed: false }, pdfPath: 'pdf/secret.pdf' },
        { id: 11, title: 'เสริม', pageCount: 4, sectionId: null, order: null, progress: { lastPage: 4, completed: true } },
    ],
};

beforeEach(() => mockRoute.mockReset());

describe('loadCompanions', () => {
    test('calls the route in-process with the cookie and returns the allow-listed payload', async () => {
        mockRoute.mockResolvedValue(response(200, BODY));
        const out = await loadCompanions(46, 'session=abc');
        const [request, context] = mockRoute.mock.calls[0];
        expect(request.url).toBe('http://player.internal/api/courses/46/companions');
        expect(request.headers).toEqual({ cookie: 'session=abc' });
        await expect(context.params).resolves.toEqual({ id: '46' });
        expect(out).toEqual({
            status: 'ok',
            preview: false,
            clipsOrder: null,
            packages: [{ id: 5, title: 'บทเรียน', pageCount: 3, sectionId: 460, order: 2, progress: { currentPage: 2, completed: false, score: 50 } }],
            books: [
                { id: 9, title: 'คู่มือ', pageCount: 12, sectionId: 461, order: 3, progress: { lastPage: 12, completed: false } },
                { id: 11, title: 'เสริม', pageCount: 4, sectionId: null, order: null, progress: { lastPage: 4, completed: true } },
            ],
        });
        expect(JSON.stringify(out)).not.toMatch(/secret|pdfPath|publishedSnapshot/);
    });

    test.each([401, 403, 404])('%i → nothing to show (the player already decided access)', async (status) => {
        mockRoute.mockResolvedValue(response(status, { error: { code: 'NOT_ENROLLED', message: 'x' } }));
        await expect(loadCompanions(46, 'c')).resolves.toMatchObject({ status: 'ok', packages: [], books: [] });
    });

    test('500, a bad body or a throw → error (the panel offers a retry)', async () => {
        mockRoute.mockResolvedValueOnce(response(500, { error: { code: 'INTERNAL_ERROR' } }));
        await expect(loadCompanions(46, 'c')).resolves.toMatchObject({ status: 'error', packages: [], books: [] });
        mockRoute.mockResolvedValueOnce({ status: 200, ok: true, json: async () => { throw new SyntaxError('bad'); } });
        await expect(loadCompanions(46, 'c')).resolves.toMatchObject({ status: 'error' });
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        mockRoute.mockRejectedValueOnce(new Error('db down'));
        await expect(loadCompanions(46, 'c')).resolves.toMatchObject({ status: 'error' });
        spy.mockRestore();
    });

    test('a bad course id never reaches the route', async () => {
        await expect(loadCompanions(0, 'c')).resolves.toMatchObject({ status: 'ok', packages: [] });
        await expect(loadCompanions(Number.NaN, 'c')).resolves.toMatchObject({ status: 'ok', packages: [] });
        expect(mockRoute).not.toHaveBeenCalled();
    });
});

describe('sanitizeCompanions', () => {
    test('drops bad ids and duplicates, caps text and counts, clamps progress', () => {
        const out = sanitizeCompanions({
            packages: [{ id: '5' }, { id: -1, title: 'x' }, { id: 5, title: 'dup' }, { id: 6, title: 'ก'.repeat(500), pageCount: 3, order: 'x', progress: { currentPage: 99, completed: 'yes', score: 900 } }],
            books: [{ id: 'abc' }, { id: 7, pageCount: 2, progress: { lastPage: -3, completed: true } }],
        });
        expect(out.packages.map((p) => p.id)).toEqual([5, 6]);
        expect(out.packages[1].title).toHaveLength(200);
        expect(out.packages[1].order).toBeNull();
        expect(out.packages[1].progress).toEqual({ currentPage: 3, completed: false, score: 100 });
        expect(out.books).toEqual([{ id: 7, title: '', pageCount: 2, sectionId: null, order: null, progress: { lastPage: null, completed: true } }]);
    });

    test('preview (admin / course instructor) carries no progress', () => {
        const out = sanitizeCompanions({ ...BODY, preview: true });
        expect(out.preview).toBe(true);
        expect([...out.packages, ...out.books].every((item) => item.progress === null)).toBe(true);
    });

    test('at most 50 of each', () => {
        const many = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, title: 't', pageCount: 1 }));
        expect(sanitizeCompanions({ packages: many, books: many }).packages).toHaveLength(50);
    });
});

describe('lessonRows (section order around the clips)', () => {
    const pkg = (id, order) => ({ id, title: `p${id}`, pageCount: 1, order });
    const book = (id, order) => ({ id, title: `b${id}`, pageCount: 1, order });

    test('clips take the lowest free section order; companions sort around them', () => {
        expect(clipsAnchor([2, 3])).toBe(1);
        expect(clipsAnchor([1, 3])).toBe(2);
        expect(clipsAnchor([1, 2], 5)).toBe(5);
        const { rows, courseBooks } = lessonRows(2, { packages: [pkg(4, 3), pkg(3, 1)], books: [book(9, 4), book(8, null)] });
        expect(rows.map((r) => (r.kind === 'clip' ? `c${r.index}` : `${r.kind[0]}${r.item.id}`))).toEqual(['p3', 'c0', 'c1', 'p4', 'b9']);
        expect(courseBooks.map((b) => b.id)).toEqual([8]);
    });

    test('the API clips order wins when it is sent; same order → package before book', () => {
        const { rows } = lessonRows(1, { clipsOrder: 3, packages: [pkg(4, 2)], books: [book(9, 2), book(10, 5)] });
        expect(rows.map((r) => (r.kind === 'clip' ? 'clip' : `${r.kind[0]}${r.item.id}`))).toEqual(['p4', 'b9', 'clip', 'b10']);
    });

    test('no companions → just the clips', () => {
        expect(lessonRows(3, null).rows.map((r) => r.kind)).toEqual(['clip', 'clip', 'clip']);
    });
});
