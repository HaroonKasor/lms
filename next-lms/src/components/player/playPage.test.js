/**
 * @jest-environment node
 */
// /courses/[id]/play decides access on the server, before any client code:
// unknown → 404, signed out → /login, not enrolled → the course page with a
// toast param, a section-based course → the legacy /learn player.

const mockNotFound = jest.fn(() => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
});
const mockRedirect = jest.fn((url) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
});
jest.mock('next/navigation', () => ({
    notFound: () => mockNotFound(),
    redirect: (url) => mockRedirect(url),
}));

const mockLoad = jest.fn();
jest.mock('@/components/player/data', () => ({ loadPlayerPage: (...args) => mockLoad(...args) }));
jest.mock('@/components/course-detail/data', () => ({
    parseCourseId: jest.requireActual('@/components/course-detail/data').parseCourseId,
}));
jest.mock('@/components/player/PlayerView', () => function PlayerView() {
    return null;
});
jest.mock('@/components/player/package/PackageView', () => function PackageView() {
    return null;
});
jest.mock('@/components/player/PlayerBlocked', () => function PlayerBlocked() {
    return null;
});
jest.mock('@/components/player/PlayerLoadError', () => function PlayerLoadError() {
    return null;
});
// course-detail/data imports server-only modules; only parseCourseId is real.
jest.mock('@/lib/prisma', () => ({}));
jest.mock('@/lib/server/auth', () => ({}));
jest.mock('@/lib/server/enterprise-context', () => ({}));
jest.mock('@/lib/server/public-catalogue', () => ({}));
jest.mock('@/lib/course-authoring/rules', () => ({}));
jest.mock('@/app/api/courses/[id]/route', () => ({}));
jest.mock('@/app/api/enrollments/route', () => ({}));
jest.mock('@/app/api/course-reviews/route', () => ({}));
jest.mock('@/app/api/paths/[id]/route', () => ({}));
jest.mock('@/app/api/instructors/[id]/route', () => ({}));
jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: jest.fn() }));

const page = require('@/app/courses/[id]/play/page.js').default;

const props = (id, query = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) });

beforeEach(() => jest.clearAllMocks());

describe('/courses/[id]/play', () => {
    it.each(['abc', '0', '-1', '1e3', '99999999999'])('bad id %p → 404 without loading anything', async (id) => {
        await expect(page(props(id))).rejects.toThrow('404');
        expect(mockLoad).not.toHaveBeenCalled();
    });

    it('unknown course → 404', async () => {
        mockLoad.mockResolvedValue({ status: 'notFound' });
        await expect(page(props('999'))).rejects.toThrow('404');
    });

    it('not enrolled → the course page with a toast param', async () => {
        mockLoad.mockResolvedValue({ status: 'notEnrolled' });
        await expect(page(props('54'))).rejects.toThrow('NEXT_REDIRECT;/courses/54?toast=not-enrolled');
    });

    it('outside the learning window → the course page with its own toast param', async () => {
        mockLoad.mockResolvedValue({ status: 'notAvailable' });
        await expect(page(props('54'))).rejects.toThrow('NEXT_REDIRECT;/courses/54?toast=not-available');
    });

    it('a course without a media course → the legacy /learn player', async () => {
        mockLoad.mockResolvedValue({ status: 'notMedia' });
        await expect(page(props('46'))).rejects.toThrow('NEXT_REDIRECT;/courses/46/learn');
    });

    it('signed out → /login, keeping only valid player params', async () => {
        mockLoad.mockResolvedValue({ status: 'unauthenticated' });
        await expect(page(props('54', { t: '90', clip: '6', tab: 'notes', evil: 'x' }))).rejects.toThrow(
            `NEXT_REDIRECT;/login?next=${encodeURIComponent('/courses/54/play?clip=6&t=90&tab=notes')}`,
        );
        await expect(page(props('54', { t: '-1', tab: '<script>' }))).rejects.toThrow(
            `NEXT_REDIRECT;/login?next=${encodeURIComponent('/courses/54/play')}`,
        );
    });

    it('enrolled but not playable now → the blocked view with the backend message (no redirect)', async () => {
        const course = { id: 54, title: 'x', mediaCourseId: 6 };
        mockLoad.mockResolvedValue({ status: 'blocked', code: 'LEARN_WINDOW_EXPIRED', message: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว', course });
        const element = await page(props('54'));
        expect(element.props).toEqual({ course, code: 'LEARN_WINDOW_EXPIRED', message: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว' });
        expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('a server error renders the retry page instead of throwing', async () => {
        mockLoad.mockResolvedValue({ status: 'error' });
        const element = await page(props('54'));
        expect(element.props).toEqual({ courseId: 54 });
    });

    it('ok → the player with validated deep-link params', async () => {
        const player = { noSkip: true, items: [], resume: null };
        mockLoad.mockResolvedValue({ status: 'ok', course: { id: 54, title: 'x', mediaCourseId: 6 }, player });
        const element = await page(props('54', { t: '1e3', clip: '6', tab: 'ai' }));
        expect(element.props).toMatchObject({ startAt: null, startClip: 6, initialTab: 'ai', player });
        const second = await page(props('54', { t: '120', tab: 'nope' }));
        expect(second.props).toMatchObject({ startAt: 120, startClip: null, initialTab: 'lessons' });
    });

    it('?package=<id> opens the package view only for a package of this course', async () => {
        const course = { id: 54, title: 'x', mediaCourseId: 6 };
        const companions = { packages: [{ id: 3, title: 'p', pageCount: 2 }], books: [] };
        mockLoad.mockResolvedValue({ status: 'ok', course, player: { noSkip: false, items: [], resume: null }, companions });
        const element = await page(props('54', { package: '3' }));
        expect(element.props).toEqual({ course, packageId: 3 });
        const other = await page(props('54', { package: '99' }));
        expect(other.props).toMatchObject({ companions, startClip: null });
        const bad = await page(props('54', { package: '3abc' }));
        expect(bad.props).toMatchObject({ companions });
    });
});
