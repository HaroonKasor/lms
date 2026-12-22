/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
// The server attempt flow (phase4-question-bank.md §6): start/resume,
// server deadline, debounced autosave, submit with per-question review.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

import { ToastProvider } from '@/components/ui/Toast';
import QuizApp, { attemptRoutesMissing } from './QuizApp';
import { attemptAnswersPayload, normalizeAttempt } from './machine';

const COURSE = { id: 50, title: 'Excel เพื่อการทำงาน' };
const NOW = Date.parse('2026-11-14T07:20:00.000Z');

const bankDetail = {
    id: 12, courseId: 50, title: 'แบบทดสอบคลังข้อสอบ', passingScore: 60, timeLimit: 5, maxAttempts: 3,
    source: 'bank', questionCount: 3, questions: [], attempts: [],
};

function openAttempt(overrides = {}) {
    return {
        id: 91, quizId: 12, status: 'in_progress', attemptNo: 1,
        startedAt: '2026-11-14T07:20:00.000Z', expiresAt: '2026-11-14T07:22:00.000Z', timeLimitMin: 5, questionCount: 3,
        questions: [
            { id: 501, seq: 1, type: 'single_choice', stem: 'สูตรรวมยอด', options: [{ id: 'c', text: 'COUNT' }, { id: 'a', text: 'SUM' }], response: { optionId: 'a' } },
            { id: 502, seq: 2, type: 'multiple_choice', stem: 'ฟังก์ชันค้นหา', options: [{ id: 'x', text: 'VLOOKUP' }, { id: 'y', text: 'XLOOKUP' }, { id: 'z', text: 'SUM' }], response: null },
            { id: 503, seq: 3, type: 'fill_blank', stem: 'นามสกุลไฟล์', response: null },
        ],
        ...overrides,
    };
}

function makeFetcher({ start, submitted } = {}) {
    const calls = [];
    const fetcher = jest.fn(async (path, options = {}) => {
        calls.push({ path, options });
        if (path.startsWith('/api/quizzes?id=')) return { ok: true, status: 200, data: bankDetail };
        if (path.startsWith('/api/quizzes?courseId=')) return { ok: true, status: 200, data: [bankDetail] };
        if (path === '/api/quizzes/12/attempts') return start || { ok: true, status: 201, data: { attempt: openAttempt() } };
        if (path === '/api/quizzes/attempts/91/answers') return { ok: true, status: 200, data: { saved: options.body.answers.length } };
        if (path === '/api/quizzes/attempts/91/submit') return submitted;
        if (path.endsWith('/questionnaire')) return { ok: true, status: 200, data: { status: 'NOT_REQUIRED' } };
        return { ok: false, status: 404, error: { code: 'NOT_FOUND', message: 'x' } };
    });
    return { fetcher, calls };
}

// The server clock is 1 s ahead of the page.
const serverStart = jest.fn(async () => ({ startedAtMs: Date.now() + 1000, localStartMs: Date.now() }));

function setup(fetcher) {
    return render(
        <ToastProvider>
            <QuizApp course={COURSE} fetcher={fetcher} serverStart={serverStart} />
        </ToastProvider>,
    );
}

beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
});
afterEach(() => {
    jest.useRealTimers();
});

describe('attempt flow', () => {
    it('detects a server without the attempt routes', () => {
        expect(attemptRoutesMissing({ status: 404, error: { code: 'NOT_FOUND' } })).toBe(true);
        expect(attemptRoutesMissing({ status: 405 })).toBe(true);
        expect(attemptRoutesMissing({ status: 404, error: { code: 'QUIZ_NOT_FOUND' } })).toBe(false);
        expect(attemptRoutesMissing({ status: 409, error: { code: 'ATTEMPTS_EXHAUSTED' } })).toBe(false);
    });

    it('builds responses per type and leaves empty answers out', () => {
        const attempt = normalizeAttempt(openAttempt());
        expect(attempt.answers).toEqual({ 0: 'a' });
        expect(attemptAnswersPayload(attempt.questions, { 0: 'a', 1: ['x', 'y'], 2: '  .xlsx ' })).toEqual([
            { questionId: 501, response: { optionId: 'a' } },
            { questionId: 502, response: { optionIds: ['x', 'y'] } },
            { questionId: 503, response: { text: '.xlsx' } },
        ]);
        expect(attemptAnswersPayload(attempt.questions, { 1: [], 2: '   ' })).toEqual([]);
    });

    it('shows a bank quiz by its question count, resumes the saved answer and counts down to the server deadline', async () => {
        const { fetcher } = makeFetcher();
        setup(fetcher);
        expect(await screen.findByText('3 ข้อ')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await screen.findByRole('heading', { name: 'สูตรรวมยอด' });
        // Resumed: the saved answer is checked.
        expect(screen.getByLabelText('SUM')).toBeChecked();
        // expiresAt 07:22 server = 07:21:59 local → 1:59 left, not the 5-minute limit.
        await act(async () => {
            jest.advanceTimersByTime(600);
        });
        expect(screen.getByText('เหลือเวลา 01:59')).toBeInTheDocument();
    });

    it('autosaves once per pause with only the changed answers', async () => {
        const { fetcher, calls } = makeFetcher();
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await screen.findByRole('heading', { name: 'สูตรรวมยอด' });
        fireEvent.click(screen.getByRole('button', { name: 'ข้อถัดไป' }));
        await screen.findByRole('heading', { name: 'ฟังก์ชันค้นหา' });
        fireEvent.click(screen.getByLabelText('VLOOKUP'));
        fireEvent.click(screen.getByLabelText('XLOOKUP'));
        await act(async () => {
            jest.advanceTimersByTime(300);
        });
        expect(calls.filter((call) => call.options.method === 'PUT')).toHaveLength(0);
        await act(async () => {
            jest.advanceTimersByTime(900);
        });
        const puts = calls.filter((call) => call.options.method === 'PUT');
        expect(puts).toHaveLength(1);
        expect(puts[0].options.body).toEqual({ answers: [{ questionId: 502, response: { optionIds: ['x', 'y'] } }] });
        // Nothing changed since: no second save.
        await act(async () => {
            jest.advanceTimersByTime(2000);
        });
        expect(calls.filter((call) => call.options.method === 'PUT')).toHaveLength(1);
    });

    it('submits every answer and shows the per-question review the server returned', async () => {
        const submitted = {
            ok: true,
            status: 200,
            data: {
                attempt: openAttempt({
                    status: 'submitted',
                    questions: [
                        { ...openAttempt().questions[0], isCorrect: true, correctAnswer: { optionId: 'a' } },
                        { ...openAttempt().questions[1], response: { optionIds: ['x'] }, isCorrect: false, correctAnswer: { optionIds: ['x', 'y'] }, explanation: 'ทั้งสองฟังก์ชันใช้ค้นหาข้อมูล' },
                        { ...openAttempt().questions[2], isCorrect: false, correctAnswer: { accepted: ['.xlsx', 'xlsx'] } },
                    ],
                    result: { score: 33.33, passed: false, correct: 1, total: 3, timedOut: false, attemptsUsed: 1, attemptsLeft: 2 },
                }),
            },
        };
        const { fetcher, calls } = makeFetcher({ submitted });
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await screen.findByRole('heading', { name: 'สูตรรวมยอด' });
        fireEvent.click(screen.getByRole('button', { name: 'ข้อ 2, ยังไม่ตอบ' }));
        fireEvent.click(await screen.findByLabelText('VLOOKUP'));
        // No key anywhere before submit.
        expect(document.body.textContent).not.toMatch(/เฉลย/);
        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ส่งคำตอบเลย' }));
        expect(await screen.findByText('เฉลยรายข้อ')).toBeInTheDocument();
        const submit = calls.find((call) => call.path === '/api/quizzes/attempts/91/submit');
        expect(submit.options.body).toEqual({ answers: [{ questionId: 501, response: { optionId: 'a' } }, { questionId: 502, response: { optionIds: ['x'] } }] });
        expect(screen.getByText('33%')).toBeInTheDocument();
        expect(screen.getByText(/เฉลย VLOOKUP, XLOOKUP/)).toBeInTheDocument();
        expect(screen.getByText('เฉลย .xlsx / xlsx')).toBeInTheDocument();
        expect(screen.getByText('ทั้งสองฟังก์ชันใช้ค้นหาข้อมูล')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ทำอีกครั้ง · เหลือ 2 ครั้ง' })).toBeEnabled();
        // The legacy one-shot endpoint was never used.
        expect(calls.some((call) => call.path === '/api/quizzes' && call.options.method === 'POST')).toBe(false);
    });

    it('a bank quiz does not fall back to the legacy submit', async () => {
        const { fetcher } = makeFetcher({ start: { ok: false, status: 404, error: { code: 'NOT_FOUND', message: 'x' } } });
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await waitFor(() => expect(screen.getByText('ไม่พบแบบทดสอบนี้')).toBeInTheDocument());
        expect(screen.queryByRole('navigation', { name: 'รายการข้อสอบ' })).not.toBeInTheDocument();
    });
});
