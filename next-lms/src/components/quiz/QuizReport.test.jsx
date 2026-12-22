/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
import { ToastProvider } from '@/components/ui/Toast';
import QuizApp from './QuizApp';
import { reportFromAttempt } from './machine';

const COURSE = { id: 50, title: 'Excel เพื่อการทำงาน' };
const QUIZ = {
    id: 1,
    courseId: 50,
    title: 'แบบทดสอบท้ายบท',
    source: 'bank',
    questionCount: 2,
    passingScore: 70,
    timeLimit: 10,
    maxAttempts: 3,
    attempts: [
        { id: 901, attemptNo: 1, score: 50, passed: false, submittedAt: '2026-11-13T07:30:00.000Z', startedAt: '2026-11-13T07:20:00.000Z' },
        { id: 902, attemptNo: 2, score: 100, passed: true, submittedAt: '2026-11-14T07:30:00.000Z', startedAt: '2026-11-14T07:21:00.000Z' },
    ],
};

function attempt(over = {}) {
    return {
        id: 901,
        quizId: 1,
        status: 'submitted',
        attemptNo: 1,
        startedAt: '2026-11-13T07:20:00.000Z',
        submittedAt: '2026-11-13T07:30:00.000Z',
        questions: [
            { id: 1, seq: 1, type: 'single_choice', stem: 'สูตรใดใช้หาผลรวม', options: [{ id: 'a', text: '=SUM()' }, { id: 'b', text: '=ADD()' }], response: { optionId: 'b' }, isCorrect: false, correctAnswer: { optionId: 'a' } },
            { id: 2, seq: 2, type: 'single_choice', stem: 'นามสกุลไฟล์ Excel', options: [{ id: 'x', text: '.xlsx' }, { id: 'y', text: '.docx' }], response: { optionId: 'x' }, isCorrect: true, correctAnswer: { optionId: 'x' } },
        ],
        result: { score: 50, passed: false, correct: 1, total: 2, timedOut: false },
        ...over,
    };
}

function makeFetcher(attemptResponse) {
    return jest.fn(async (path) => {
        if (path.startsWith('/api/quizzes?id=')) return { ok: true, status: 200, data: QUIZ };
        if (path.startsWith('/api/quizzes/attempts/')) return typeof attemptResponse === 'function' ? attemptResponse(path) : attemptResponse;
        if (path.endsWith('/questionnaire')) return { ok: true, status: 200, data: { status: 'NONE' } };
        return { ok: false, status: 404, error: { message: 'nope' } };
    });
}

function setup(props) {
    return render(
        <ToastProvider>
            <QuizApp course={COURSE} quizId={1} {...props} />
        </ToastProvider>,
    );
}

describe('reportFromAttempt', () => {
    const quiz = { id: 1, maxAttempts: 3, attempts: [] };
    test('a submitted attempt of this quiz: score, review rows released by the server, duration', () => {
        const report = reportFromAttempt({ attempt: attempt() }, quiz);
        expect(report.attemptNo).toBe(1);
        expect(report.result).toMatchObject({ score: 50, passed: false, correct: 1, total: 2, durationMs: 600000 });
        expect(report.result.reviewRows.map((row) => row.status)).toEqual(['wrong', 'correct']);
    });
    test('never a report for an attempt still in progress or of another quiz', () => {
        expect(reportFromAttempt({ attempt: attempt({ status: 'in_progress', result: undefined }) }, quiz)).toBeNull();
        expect(reportFromAttempt({ attempt: attempt({ quizId: 2 }) }, quiz)).toBeNull();
        expect(reportFromAttempt({}, quiz)).toBeNull();
    });
    test('score-only review mode: no key, so no review rows', () => {
        const scoreOnly = attempt({ questions: attempt().questions.map(({ isCorrect, correctAnswer, ...rest }) => rest) });
        expect(reportFromAttempt({ attempt: scoreOnly }, quiz).result.reviewRows).toEqual([]);
    });
});

describe('QuizApp past-attempt report (?attempt=)', () => {
    it('lists a "ดูผล" link per submitted attempt on the launch screen', async () => {
        setup({ fetcher: makeFetcher({ ok: true, status: 200, data: { attempt: attempt() } }) });
        const link = await screen.findByRole('link', { name: 'ดูผลครั้งที่ 1' });
        expect(link).toHaveAttribute('href', '/courses/50/quiz?quiz=1&attempt=901');
    });

    it('renders the read-only report with review and a way back to the quiz', async () => {
        const fetcher = makeFetcher({ ok: true, status: 200, data: { attempt: attempt() } });
        setup({ fetcher, attemptId: 901 });
        expect(await screen.findByRole('heading', { name: /ครั้งที่ 1/ })).toBeInTheDocument();
        expect(screen.getByText('50%')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปหน้าแบบทดสอบ' })).toHaveAttribute('href', '/courses/50/quiz?quiz=1');
        expect(screen.queryByRole('button', { name: /ทำใหม่/ })).not.toBeInTheDocument();
        expect(fetcher).toHaveBeenCalledWith('/api/quizzes/attempts/901');
    });

    it('an unsubmitted attempt is not shown as a report (no answer key mid-attempt)', async () => {
        setup({ fetcher: makeFetcher({ ok: true, status: 200, data: { attempt: attempt({ status: 'in_progress', result: undefined }) } }), attemptId: 901 });
        expect(await screen.findByText('ไม่พบผลแบบทดสอบครั้งนี้')).toBeInTheDocument();
        expect(screen.queryByText('สูตรใดใช้หาผลรวม')).not.toBeInTheDocument();
    });

    it('a load failure shows a red box with retry, which loads again', async () => {
        let calls = 0;
        const fetcher = makeFetcher(() => {
            calls += 1;
            return calls === 1 ? { ok: false, status: 500, error: { message: 'x' } } : { ok: true, status: 200, data: { attempt: attempt() } };
        });
        setup({ fetcher, attemptId: 901 });
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('โหลดผลแบบทดสอบไม่สำเร็จ');
        fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByRole('heading', { name: /ครั้งที่ 1/ })).toBeInTheDocument();
    });
});
