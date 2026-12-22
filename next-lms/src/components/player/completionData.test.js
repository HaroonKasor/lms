/**
 * @jest-environment node
 */
const mockSession = jest.fn();
const mockLoadCourse = jest.fn();
const mockLoadReviews = jest.fn();
const mockEnrollments = jest.fn();
const mockPlayer = jest.fn();
const mockCertificates = jest.fn();
const mockQuestionnaire = jest.fn();
const mockCatalogue = jest.fn();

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
jest.mock('@/lib/server/auth', () => ({ getCookieStoreSession: (...a) => mockSession(...a) }));
jest.mock('@/components/course-detail/data', () => ({ loadCourse: (...a) => mockLoadCourse(...a), loadReviews: (...a) => mockLoadReviews(...a) }));
jest.mock('@/lib/server/public-catalogue', () => ({ listPublicCourses: (...a) => mockCatalogue(...a), toCourseCard: (row) => row }));
jest.mock('@/app/api/media-courses/[id]/player/route', () => ({ GET: (...a) => mockPlayer(...a) }));
jest.mock('@/app/api/enrollments/route', () => ({ GET: (...a) => mockEnrollments(...a) }));
jest.mock('@/app/api/certificates/route', () => ({ GET: (...a) => mockCertificates(...a) }));
jest.mock('@/app/api/courses/[id]/questionnaire/route', () => ({ GET: (...a) => mockQuestionnaire(...a) }));

const { loadCompletionPage } = require('./completionData');

const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ uid: 194, role: 'learner' });
    mockLoadCourse.mockResolvedValue({ status: 'ok', course: { id: 54, title: 'การนำเสนอ', hasCertificate: true, mediaCourseId: 6, category: { id: 3 } } });
    mockEnrollments.mockResolvedValue(response(200, [{ courseId: 54, status: 'COMPLETED', completedAt: '2026-11-14T01:00:00.000Z' }]));
    mockPlayer.mockResolvedValue(response(200, {
        items: [{ id: 6, mediaItem: { id: 6, title: 'คลิป', type: 'YOUTUBE', youtubeId: 'M7lc1UVf-VE' }, progress: { completed: true, maxPositionSec: 240 } }],
        progress: [{ watchedSeconds: 250 }, { watchedSeconds: 'x' }],
    }));
    mockCertificates.mockResolvedValue(response(200, [
        { kind: 'course', courseId: 54, status: 'issued', verifyCode: 'cert_Q1', recipientName: 'ชื่อจริง นามสกุล', userId: 194 },
    ]));
    mockQuestionnaire.mockResolvedValue(response(200, { questionnaire: { id: 1 }, status: 'ALREADY_ANSWERED', requiredForCertificate: true }));
    mockLoadReviews.mockResolvedValue({ status: 'ok', data: { mine: { id: 9, rating: 4, comment: 'ดี' } } });
    mockCatalogue.mockResolvedValue([
        { id: 54, category: { id: 3 }, enrollmentCount: 99 },
        { id: 60, category: { id: 9 }, enrollmentCount: 50 },
        { id: 61, category: { id: 3 }, enrollmentCount: 5 },
        { id: 62, category: { id: 3 }, enrollmentCount: 7 },
        { id: 63, category: null, enrollmentCount: 1 },
    ]);
});

describe('loadCompletionPage', () => {
    it('signed out / unknown course', async () => {
        mockSession.mockResolvedValueOnce(null);
        await expect(loadCompletionPage(54)).resolves.toEqual({ status: 'unauthenticated' });
        mockLoadCourse.mockResolvedValueOnce({ status: 'notFound' });
        await expect(loadCompletionPage(54)).resolves.toEqual({ status: 'notFound' });
    });

    it.each([[[]], [[{ courseId: 54, status: 'PENDING' }]], [[{ courseId: 54, status: 'CANCELLED' }]]])('no active enrolment %j → notEnrolled', async (rows) => {
        mockEnrollments.mockResolvedValueOnce(response(200, rows));
        await expect(loadCompletionPage(54)).resolves.toEqual({ status: 'notEnrolled' });
        expect(mockCertificates).not.toHaveBeenCalled();
    });

    it('still learning → notCompleted, nothing else is read', async () => {
        mockEnrollments.mockResolvedValueOnce(response(200, [{ courseId: 54, status: 'LEARNING' }]));
        await expect(loadCompletionPage(54)).resolves.toEqual({ status: 'notCompleted', isMedia: true });
        expect(mockPlayer).not.toHaveBeenCalled();
    });

    it('completed: real numbers, the certificate code only, own rating, related courses', async () => {
        const out = await loadCompletionPage(54);
        expect(out).toMatchObject({
            status: 'ok',
            course: { id: 54, title: 'การนำเสนอ', hasCertificate: true, isMedia: true },
            completedAt: '2026-11-14T01:00:00.000Z',
            clips: { done: 1, total: 1, watchedSeconds: 250 },
            certificate: { status: 'issued', verifyCode: 'cert_Q1', reasonCode: null },
            questionnaire: { status: 'ALREADY_ANSWERED', requiredForCertificate: true },
            myReview: { id: 9, rating: 4 },
        });
        expect(JSON.stringify(out)).not.toContain('ชื่อจริง');
        // same category first (by popularity), never the course itself
        expect(out.related.map((c) => c.id)).toEqual([62, 61, 60]);
    });

    it('a held certificate keeps its reason; a failed certificate lookup is reported, not invented', async () => {
        mockCertificates.mockResolvedValueOnce(response(200, [{ id: null, courseId: 54, status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED' }]));
        expect((await loadCompletionPage(54)).certificate).toEqual({ status: 'pending', verifyCode: null, reasonCode: 'QUESTIONNAIRE_REQUIRED' });
        mockCertificates.mockResolvedValueOnce(response(500, null));
        const out = await loadCompletionPage(54);
        expect(out.certificate).toBeNull();
        expect(out.certificateError).toBe(true);
    });

    it('an enrolment lookup failure is an error page', async () => {
        mockEnrollments.mockResolvedValueOnce(response(500, null));
        await expect(loadCompletionPage(54)).resolves.toEqual({ status: 'error' });
    });
});
