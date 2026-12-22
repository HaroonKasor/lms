/**
 * @jest-environment node
 */
// /courses/[id]/complete: who may see the B5.1 summary, and the data behind it.

const mockNotFound = jest.fn(() => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
});
const mockRedirect = jest.fn((url) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
});
jest.mock('next/navigation', () => ({ notFound: () => mockNotFound(), redirect: (url) => mockRedirect(url) }));

const mockRequireLearner = jest.fn(async () => ({ id: 194, fullName: 'QA', role: 'learner' }));
jest.mock('@/components/catalog/shellUser', () => ({ requireLearner: (...a) => mockRequireLearner(...a) }));
const mockLoadPage = jest.fn();
jest.mock('@/components/player/completionData', () => ({ loadCompletionPage: (...a) => mockLoadPage(...a) }));
jest.mock('@/components/course-detail/data', () => ({ parseCourseId: jest.requireActual('@/components/course-detail/data').parseCourseId }));
jest.mock('@/components/shells/LearnerShell', () => function LearnerShell() {
    return null;
});
jest.mock('@/components/course-detail/AssistantButton', () => function AssistantButton() {
    return null;
});
jest.mock('@/components/player/CompletionView', () => function CompletionView() {
    return null;
});
jest.mock('@/components/player/CompletionError', () => function CompletionError() {
    return null;
});
for (const mod of ['@/lib/prisma', '@/lib/server/auth', '@/lib/server/enterprise-context', '@/lib/server/public-catalogue', '@/lib/course-authoring/rules',
    '@/app/api/courses/[id]/route', '@/app/api/enrollments/route', '@/app/api/course-reviews/route', '@/app/api/paths/[id]/route', '@/app/api/instructors/[id]/route']) {
    jest.mock(mod, () => ({}));
}
jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: jest.fn() }));

const page = require('@/app/courses/[id]/complete/page.js').default;
const props = (id) => ({ params: Promise.resolve({ id }) });

beforeEach(() => jest.clearAllMocks());

describe('/courses/[id]/complete', () => {
    it.each(['x', '0', '1e3'])('bad id %p → 404', async (id) => {
        await expect(page(props(id))).rejects.toThrow('404');
        expect(mockLoadPage).not.toHaveBeenCalled();
    });

    it('signed out → /login (via requireLearner) before any data is read', async () => {
        mockRequireLearner.mockImplementationOnce(() => {
            throw new Error('NEXT_REDIRECT;/login?next=%2Fcourses%2F54%2Fcomplete');
        });
        await expect(page(props('54'))).rejects.toThrow('/login?next=%2Fcourses%2F54%2Fcomplete');
        expect(mockLoadPage).not.toHaveBeenCalled();
    });

    it('unknown course → 404; not enrolled → the course page', async () => {
        mockLoadPage.mockResolvedValueOnce({ status: 'notFound' });
        await expect(page(props('54'))).rejects.toThrow('404');
        mockLoadPage.mockResolvedValueOnce({ status: 'notEnrolled' });
        await expect(page(props('54'))).rejects.toThrow('NEXT_REDIRECT;/courses/54?toast=not-enrolled');
    });

    it('not finished yet → back to the player (media) or the lesson page', async () => {
        mockLoadPage.mockResolvedValueOnce({ status: 'notCompleted', isMedia: true });
        await expect(page(props('54'))).rejects.toThrow('NEXT_REDIRECT;/courses/54/play');
        mockLoadPage.mockResolvedValueOnce({ status: 'notCompleted', isMedia: false });
        await expect(page(props('46'))).rejects.toThrow('NEXT_REDIRECT;/courses/46/learn');
    });

    it('ok → the view inside the learner shell; error → the retry box', async () => {
        const data = { status: 'ok', course: { id: 54, isMedia: true } };
        mockLoadPage.mockResolvedValueOnce(data);
        const shell = await page(props('54'));
        expect(shell.props.activeHref).toBe('/my-courses');
        expect(shell.props.children.props.data).toBe(data);
        expect(shell.props.chatSlot.props.href).toBe('/courses/54/play?tab=ai');
        mockLoadPage.mockResolvedValueOnce({ status: 'error' });
        const failed = await page(props('54'));
        expect(failed.props.children.props.data).toBeUndefined();
    });
});
