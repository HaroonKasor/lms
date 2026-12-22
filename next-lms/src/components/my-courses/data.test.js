/** @jest-environment node */

const mockEnrollmentsGet = jest.fn();
const mockCourseFind = jest.fn();
const mockCohortFind = jest.fn();
const mockGetSession = jest.fn();
const mockUserFind = jest.fn();
const mockNotificationsGet = jest.fn();
const mockRedirect = jest.fn((url) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { url });
});

jest.mock('react', () => ({ ...jest.requireActual('react'), cache: (fn) => fn }));
jest.mock('next/headers', () => ({
    headers: async () => new Headers({ cookie: 'skillup_session=abc; other=1' }),
    cookies: async () => ({ get: () => ({ value: 'abc' }) }),
}));
jest.mock('next/navigation', () => ({ redirect: (url) => mockRedirect(url) }));
jest.mock('@/app/api/enrollments/route', () => ({ GET: (...args) => mockEnrollmentsGet(...args) }));
jest.mock('@/app/api/notifications/route', () => ({ GET: (...args) => mockNotificationsGet(...args) }));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findMany: (...args) => mockCourseFind(...args) },
        cohorts: { findMany: (...args) => mockCohortFind(...args) },
        user: { findUnique: (...args) => mockUserFind(...args) },
    },
}));
jest.mock('@/lib/server/enterprise-context', () => ({
    ensureDefaultOrganization: async () => 8,
    getUserDisplayName: (user) => [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' '),
}));
jest.mock('@/lib/server/auth', () => ({ getCookieStoreSession: (...args) => mockGetSession(...args) }));
jest.mock('@/components/catalog/catalogData', () => ({ getPublicCards: async () => [] }));

const { loadCourseRows } = require('./data');
const { loginPath, loadUnreadCount, requireLearner } = require('../learner-home/session');

afterEach(() => jest.restoreAllMocks());

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCourseFind.mockResolvedValue([{ id: 50n, coverImagePath: '/c.png', mediaCourseId: 3n, level: 'beginner', estimatedMinutes: 90 }]);
    mockCohortFind.mockResolvedValue([{ id: 7n, name: 'รอบที่ 2', start_at: new Date('2026-11-10T00:00:00Z'), end_at: null }]);
});

describe('loadCourseRows', () => {
    test('calls the enrolment route in-process with the visitor cookie and maps rows', async () => {
        mockEnrollmentsGet.mockResolvedValue(json([{
            id: 46, courseId: 50, cohort_id: 7, status: 'LEARNING', progress: 55,
            roundName: 'รอบที่ 2', coverUrl: '/c.png', mediaCourseId: 3, level: 'beginner', estimatedMinutes: 90, media: { clipsDone: 0, clipsTotal: 4 },
            learner: { email: 'x@example.test' },
            course: { name: 'Excel', sections: [] },
        }]));
        const result = await loadCourseRows();
        const request = mockEnrollmentsGet.mock.calls[0][0];
        expect(request.headers.get('cookie')).toBe('skillup_session=abc; other=1');
        expect(new URL(request.url).pathname).toBe('/api/enrollments');
        expect(result.status).toBe('ok');
        expect(result.rows[0]).toMatchObject({ id: 46, courseId: 50, isMedia: true, coverUrl: '/c.png', round: { name: 'รอบที่ 2' } });
        expect(JSON.stringify(result.rows)).not.toContain('example.test');
        // Everything comes from the API item: no database stopgap any more.
        expect(mockCourseFind).not.toHaveBeenCalled();
        expect(mockCohortFind).not.toHaveBeenCalled();
    });

    test('route failure → error status, never an empty list', async () => {
        mockEnrollmentsGet.mockResolvedValue(json({ error: 'Internal server error' }, 500));
        expect(await loadCourseRows()).toEqual({ status: 'error' });
        mockEnrollmentsGet.mockRejectedValue(new Error('db down'));
        expect(await loadCourseRows()).toEqual({ status: 'error' });
    });

    test('an item without the extra fields still renders (no cover, not media)', async () => {
        mockEnrollmentsGet.mockResolvedValue(json([{ id: 46, courseId: 50, status: 'COMPLETED', course: { name: 'Excel' } }]));
        const result = await loadCourseRows();
        expect(result.status).toBe('ok');
        expect(result.rows[0]).toMatchObject({ tab: 'completed', coverUrl: null, isMedia: false });
    });
});

describe('requireLearner', () => {
    test('no session → /login?next=… (only same-site paths survive)', async () => {
        mockGetSession.mockResolvedValue(null);
        await expect(requireLearner('/my-courses?tab=pending')).rejects.toMatchObject({ url: '/login?next=%2Fmy-courses%3Ftab%3Dpending' });
        expect(loginPath('//evil.example')).toBe('/login?next=%2Fdashboard');
        expect(loginPath('https://evil.example')).toBe('/login?next=%2Fdashboard');
        expect(loginPath('/\\evil')).toBe('/login?next=%2Fdashboard');
    });

    test('session → viewer with display fields only', async () => {
        mockGetSession.mockResolvedValue({ uid: 9, role: 'learner', user: { email: 'x@example.test' } });
        mockUserFind.mockResolvedValue({ id: 9n, username: 'demo-learner', profile: { firstName: 'มานี', lastName: 'เรียนรู้', avatarUrl: null } });
        const { viewer } = await requireLearner('/dashboard');
        expect(viewer).toEqual({ id: 9, username: 'demo-learner', fullName: 'มานี เรียนรู้', firstName: 'มานี', role: 'learner', avatar: null, email: '' });
        // Only the viewer's own display fields + email (account menu); never the password hash.
        expect(Object.keys(mockUserFind.mock.calls[0][0].select).sort()).toEqual(['email', 'id', 'profile', 'username']);
    });

    test('unread count comes from the notifications route; failures read as 0', async () => {
        mockNotificationsGet.mockResolvedValue(json({ unreadCount: 3 }));
        expect(await loadUnreadCount()).toBe(3);
        expect(new URL(mockNotificationsGet.mock.calls[0][0].url).search).toBe('?limit=1&status=UNREAD');
        mockNotificationsGet.mockResolvedValue(json({ error: 'x' }, 500));
        expect(await loadUnreadCount()).toBe(0);
        mockNotificationsGet.mockRejectedValue(new Error('down'));
        expect(await loadUnreadCount()).toBe(0);
    });
});
