/**
 * @jest-environment node
 */
// /courses/[id]/quiz and /courses/[id]/questionnaire decide access on the
// server before any client code: bad or unknown id → 404 (no Suspense, so a
// real 404), not enrolled → the course page with a toast param, a
// questionnaire the course does not have → back to the course.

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

const mockRequireLearner = jest.fn();
jest.mock('@/components/learner-home/session', () => ({
    requireLearner: (...args) => mockRequireLearner(...args),
    loadUnreadCount: jest.fn().mockResolvedValue(0),
}));
const mockAccess = jest.fn();
jest.mock('@/components/quiz/courseAccess', () => ({
    loadCourseAccess: (...args) => mockAccess(...args),
    parseQuizParam: jest.requireActual('@/components/quiz/courseAccess').parseQuizParam,
}));
const mockQuestionnaire = jest.fn();
jest.mock('@/components/questionnaire/data', () => ({ loadQuestionnaire: (...args) => mockQuestionnaire(...args) }));
jest.mock('@/components/course-detail/data', () => ({
    parseCourseId: (raw) => {
        const text = String(raw ?? '');
        if (!/^\d{1,10}$/.test(text)) return null;
        const id = Number(text);
        return id > 0 && id <= 2147483647 ? id : null;
    },
}));
jest.mock('@/components/learner-home/LearnerPageShell', () => function Shell({ children }) {
    return children;
});
jest.mock('@/components/quiz/QuizApp', () => function QuizApp() {
    return null;
});
jest.mock('@/components/quiz/PageLoadError', () => function PageLoadError() {
    return null;
});
jest.mock('@/components/questionnaire/QuestionnaireView', () => function QuestionnaireView() {
    return null;
});
// courseAccess imports server modules at load time; they are never reached.
jest.mock('@/components/my-courses/data', () => ({}));
jest.mock('@/app/api/enrollments/route', () => ({}));

const quizPage = require('@/app/courses/[id]/quiz/page.js').default;
const questionnairePage = require('@/app/courses/[id]/questionnaire/page.js').default;

const props = (id, query = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) });

beforeEach(() => {
    jest.clearAllMocks();
    mockRequireLearner.mockResolvedValue({ viewer: { id: 1, fullName: 'มานี' } });
    mockAccess.mockResolvedValue({ status: 'ok', course: { id: 50, title: 'Excel' } });
    mockQuestionnaire.mockResolvedValue({ status: 'ok', data: { status: 'AVAILABLE', questionnaire: { id: 1, sections: [] } } });
});

describe.each([
    ['quiz', quizPage],
    ['questionnaire', questionnairePage],
])('/courses/[id]/%s', (name, page) => {
    it.each(['abc', '0', '-1', '1e3', '99999999999'])('bad id %p → 404 before the session or any load', async (id) => {
        await expect(page(props(id))).rejects.toThrow('404');
        expect(mockRequireLearner).not.toHaveBeenCalled();
        expect(mockAccess).not.toHaveBeenCalled();
    });

    it('checks the session with this page as next', async () => {
        await page(props('50'));
        expect(mockRequireLearner).toHaveBeenCalledWith(`/courses/50/${name}`);
    });

    it('unknown course → 404', async () => {
        mockAccess.mockResolvedValue({ status: 'notFound' });
        await expect(page(props('999'))).rejects.toThrow('404');
    });

    it('not enrolled → the course page with a toast param', async () => {
        mockAccess.mockResolvedValue({ status: 'notEnrolled' });
        await expect(page(props('50'))).rejects.toThrow('NEXT_REDIRECT;/courses/50?toast=not-enrolled');
    });

    it('session gone between checks → login with next', async () => {
        mockAccess.mockResolvedValue({ status: 'unauthenticated' });
        await expect(page(props('50'))).rejects.toThrow(`NEXT_REDIRECT;/login?next=${encodeURIComponent(`/courses/50/${name}`)}`);
    });

    it('a load error renders the page (with its retry box), not a redirect', async () => {
        mockAccess.mockResolvedValue({ status: 'error' });
        await expect(page(props('50'))).resolves.toBeTruthy();
        expect(mockRedirect).not.toHaveBeenCalled();
    });
});

describe('quiz page', () => {
    it('keeps a valid ?quiz= in next and ignores a bad one', async () => {
        await quizPage(props('50', { quiz: '12' }));
        expect(mockRequireLearner).toHaveBeenCalledWith('/courses/50/quiz?quiz=12');
        await quizPage(props('50', { quiz: '12abc' }));
        expect(mockRequireLearner).toHaveBeenLastCalledWith('/courses/50/quiz');
    });
});

describe('questionnaire page', () => {
    it('NOT_REQUIRED → back to the course', async () => {
        mockQuestionnaire.mockResolvedValue({ status: 'ok', data: { status: 'NOT_REQUIRED', questionnaire: null } });
        await expect(questionnairePage(props('54'))).rejects.toThrow('NEXT_REDIRECT;/courses/54');
    });

    it('API 404 → 404', async () => {
        mockQuestionnaire.mockResolvedValue({ status: 'notFound' });
        await expect(questionnairePage(props('54'))).rejects.toThrow('404');
    });

    it.each(['AVAILABLE', 'ALREADY_ANSWERED', 'NOT_ELIGIBLE'])('%s renders', async (status) => {
        mockQuestionnaire.mockResolvedValue({ status: 'ok', data: { status, questionnaire: null } });
        await expect(questionnairePage(props('53'))).resolves.toBeTruthy();
    });
});
