/**
 * @jest-environment node
 */
// The course pages must decide "unknown / private / deleted → 404" before
// any Suspense boundary, in both the page and generateMetadata.

const mockNotFound = jest.fn(() => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
});
jest.mock('next/navigation', () => ({ notFound: () => mockNotFound() }));

const mockLoadCourse = jest.fn();
jest.mock('@/components/course-detail/data', () => ({
    parseCourseId: jest.requireActual('@/components/course-detail/data').parseCourseId,
    loadCourse: (...args) => mockLoadCourse(...args),
    getViewer: jest.fn(async () => null),
    readEnrolmentFacts: jest.fn(async () => null),
    loadReviewsPage: jest.fn(),
}));
jest.mock('@/components/course-detail/CourseDetailView', () => () => null);
jest.mock('@/components/course-detail/DetailError', () => () => null);
jest.mock('@/components/course-detail/DetailShell', () => ({ children }) => children);
jest.mock('@/components/course-detail/DetailSkeleton', () => () => null);
jest.mock('@/components/course-detail/ReviewsPageView', () => () => null);

// data.js imports server-only modules; only parseCourseId is real here.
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

const detail = require('@/app/courses/[id]/page.js');
const reviews = require('@/app/courses/[id]/reviews/page.js');

const props = (id) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });

beforeEach(() => jest.clearAllMocks());

describe.each([
    ['detail page', detail],
    ['reviews page', reviews],
])('%s', (_name, mod) => {
    it.each(['abc', '0', '-1', '1e3', '99999999999'])('bad id %p → notFound() without touching the API', async (id) => {
        await expect(mod.default(props(id))).rejects.toThrow('404');
        await expect(mod.generateMetadata(props(id))).rejects.toThrow('404');
        expect(mockLoadCourse).not.toHaveBeenCalled();
    });

    it('unknown, private or deleted course (API 404) → notFound() in page and metadata', async () => {
        mockLoadCourse.mockResolvedValue({ status: 'notFound' });
        await expect(mod.default(props('999999'))).rejects.toThrow('404');
        await expect(mod.generateMetadata(props('999999'))).rejects.toThrow('404');
        expect(mockNotFound).toHaveBeenCalledTimes(2);
    });

    it('an API failure is not a 404: the page renders the error state', async () => {
        mockLoadCourse.mockResolvedValue({ status: 'error' });
        await expect(mod.default(props('46'))).resolves.toBeTruthy();
        expect(mockNotFound).not.toHaveBeenCalled();
    });
});
