/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

import { ToastProvider } from '@/components/ui/Toast';
import QuizApp from './QuizApp';

const COURSE = { id: 50, title: 'Excel เพื่อการทำงาน' };

function detail(overrides = {}) {
    return {
        id: 1,
        courseId: 50,
        title: 'แบบทดสอบท้ายบท',
        passingScore: 70,
        timeLimit: 10,
        maxAttempts: 2,
        questions: [
            // Staff-shaped payload: the key is in it, the page must never show it.
            { id: 11, question: 'สูตรใดใช้หาผลรวม', options: ['=SUM(A1:A10)', '=ADD(A1:A10)'], correctAnswer: 0 },
            { id: 12, question: 'ฟังก์ชันนับเซลล์', options: [{ id: 'a', text: 'COUNT' }, { id: 'b', text: 'SUMIF' }], correctAnswer: 0 },
            { id: 13, question: 'นามสกุลไฟล์ Excel', options: ['.xlsx', '.docx'] },
        ],
        attempts: [],
        ...overrides,
    };
}

function makeFetcher({ list = [{ id: 1, title: 'แบบทดสอบท้ายบท', passingScore: 70, timeLimit: 10 }], quiz = detail(), submit, questionnaire = { status: 'AVAILABLE' } } = {}) {
    const calls = [];
    let current = quiz;
    const fetcher = jest.fn(async (path, options = {}) => {
        calls.push({ path, options });
        if (path.startsWith('/api/quizzes?courseId=')) return list instanceof Error ? { ok: false, status: 500, error: { message: 'x' } } : { ok: true, status: 200, data: list };
        if (path.startsWith('/api/quizzes?id=')) return { ok: true, status: 200, data: current };
        if (path === '/api/quizzes' && options.method === 'POST') {
            const result = typeof submit === 'function' ? submit(options.body) : submit;
            if (result?.ok && result.data?.attempt) {
                current = { ...current, attempts: [...current.attempts, { attemptNo: current.attempts.length + 1, score: result.data.attempt.score, passed: result.data.attempt.passed, submittedAt: '2026-11-14T07:32:00.000Z' }] };
            }
            return result;
        }
        if (path.endsWith('/questionnaire')) return { ok: true, status: 200, data: questionnaire };
        return { ok: false, status: 404, error: { message: 'nope' } };
    });
    return { fetcher, calls };
}

const serverStart = jest.fn(async () => ({ startedAtMs: Date.parse('2026-11-14T07:20:00.000Z'), localStartMs: Date.now() }));

function setup(props) {
    return render(
        <ToastProvider>
            <QuizApp course={COURSE} serverStart={serverStart} {...props} />
        </ToastProvider>,
    );
}

async function startQuiz() {
    fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
    await screen.findByRole('heading', { name: 'สูตรใดใช้หาผลรวม' });
}

afterEach(() => {
    jest.useRealTimers();
});

describe('QuizApp', () => {
    it('loads the only quiz of the course into the intro (L1.1)', async () => {
        const { fetcher } = makeFetcher();
        setup({ fetcher });
        expect(screen.getByText('กำลังโหลดแบบทดสอบ')).toBeInTheDocument();
        expect(await screen.findByRole('heading', { name: 'แบบทดสอบท้ายบท' })).toBeInTheDocument();
        expect(screen.getByText('3 ข้อ')).toBeInTheDocument();
        expect(screen.getByText('10 นาที')).toBeInTheDocument();
        expect(screen.getByText('70%')).toBeInTheDocument();
        expect(screen.getByText('2 จาก 2 ครั้ง')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่เคยทำแบบทดสอบนี้')).toBeInTheDocument();
    });

    it('shows the empty state and the error state with a retry', async () => {
        const empty = makeFetcher({ list: [] });
        const { unmount } = setup({ fetcher: empty.fetcher });
        expect(await screen.findByText('คอร์สนี้ยังไม่มีแบบทดสอบ')).toBeInTheDocument();
        unmount();

        const broken = makeFetcher({ list: new Error('down') });
        setup({ fetcher: broken.fetcher });
        expect(await screen.findByText('โหลดแบบทดสอบไม่สำเร็จ')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        await waitFor(() => expect(broken.fetcher.mock.calls.filter(([p]) => p.includes('courseId')).length).toBe(2));
    });

    it('treats a quiz of another course as not found', async () => {
        const { fetcher } = makeFetcher({ quiz: detail({ courseId: 99 }) });
        setup({ fetcher, quizId: 1 });
        expect(await screen.findByText('ไม่พบแบบทดสอบนี้')).toBeInTheDocument();
    });

    it('never renders an answer key while taking or after submit (L1.2 → L1.4)', async () => {
        const { fetcher } = makeFetcher({ submit: { ok: true, status: 200, data: { success: true, attempt: { score: 100, passed: true, total: 3, correct: 3, attemptsUsed: 1, attemptsLeft: 1 } } } });
        const { container } = setup({ fetcher });
        await startQuiz();
        expect(container.textContent).not.toMatch(/เฉลย|correctAnswer/);
        fireEvent.click(screen.getByLabelText('=SUM(A1:A10)'));
        fireEvent.click(screen.getByRole('button', { name: 'ข้อ 3, ยังไม่ตอบ' }));
        fireEvent.click(screen.getByLabelText('.xlsx'));
        fireEvent.click(screen.getByRole('button', { name: 'ข้อ 2, ยังไม่ตอบ' }));
        fireEvent.click(screen.getByLabelText('COUNT'));
        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('ส่งคำตอบทั้ง 3 ข้อ?')).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: 'ส่งคำตอบเลย' }));
        expect(await screen.findByText('ผ่านแล้ว')).toBeInTheDocument();
        expect(container.textContent).not.toMatch(/เฉลยรายข้อ/);
        // A pass with an available questionnaire offers it.
        expect(await screen.findByRole('link', { name: 'ไปทำแบบสอบถามหลังเรียน' })).toHaveAttribute('href', '/courses/50/questionnaire');
    });

    it('navigates, flags and lists the unanswered questions in the confirm (L1.3)', async () => {
        const submit = jest.fn(() => ({ ok: true, status: 200, data: { success: true, attempt: { score: 33, passed: false, total: 3, correct: 1, attemptsUsed: 1, attemptsLeft: 1 } } }));
        const { fetcher, calls } = makeFetcher({ submit });
        setup({ fetcher });
        await startQuiz();
        fireEvent.click(screen.getByLabelText('=ADD(A1:A10)'));
        fireEvent.click(screen.getByRole('button', { name: 'ข้อถัดไป' }));
        expect(await screen.findByRole('heading', { name: 'ฟังก์ชันนับเซลล์' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ทำเครื่องหมายไว้' }));
        expect(screen.getByRole('button', { name: 'เอาเครื่องหมายออก' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'ข้อ 2, ยังไม่ตอบ, ทำเครื่องหมายไว้, ข้อปัจจุบัน' })).toHaveAttribute('aria-current', 'step');
        expect(screen.getByText('ตอบแล้ว 1 ข้อ')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่ตอบ 2 ข้อ')).toBeInTheDocument();
        expect(screen.getByText('ทำเครื่องหมายไว้ 1 ข้อ')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ข้อก่อนหน้า' }));
        expect(await screen.findByRole('heading', { name: 'สูตรใดใช้หาผลรวม' })).toBeInTheDocument();

        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('ส่งคำตอบทั้งที่ยังไม่ได้ตอบ 2 ข้อ?')).toBeInTheDocument();
        expect(within(dialog).getByText('ข้อ 2 (ทำเครื่องหมายไว้), 3')).toBeInTheDocument();
        expect(within(dialog).getByText('1 จาก 2 ครั้ง')).toBeInTheDocument();
        expect(within(dialog).getByText('ส่งแล้วแก้ไขไม่ได้ ข้อที่ว่างจะได้ 0 คะแนน')).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: 'กลับไปทำต่อ' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(submit).not.toHaveBeenCalled();

        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ส่งคำตอบเลย' }));
        expect(await screen.findByText('ไม่ผ่าน')).toBeInTheDocument();
        const post = calls.find((call) => call.path === '/api/quizzes' && call.options.method === 'POST');
        expect(post.options.body).toEqual({ quizId: 1, answers: { 0: 1 }, startedAt: '2026-11-14T07:20:00.000Z' });
        // L1.5: failed, can retry.
        expect(screen.getByRole('button', { name: 'ทำอีกครั้ง · เหลือ 1 ครั้ง' })).toBeEnabled();
        expect(screen.getByText('ตอบถูก 1 จาก 3 ข้อ')).toBeInTheDocument();
    });

    it('locks the submit: a double confirm sends one request', async () => {
        let resolve;
        const submit = jest.fn(() => new Promise((r) => { resolve = r; }));
        const { fetcher } = makeFetcher({ submit });
        setup({ fetcher });
        await startQuiz();
        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'ส่งคำตอบเลย' });
        fireEvent.click(confirm);
        fireEvent.click(confirm);
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
        await act(async () => resolve({ ok: true, status: 200, data: { attempt: { score: 0, passed: false, total: 3, correct: 0, attemptsUsed: 1, attemptsLeft: 1 } } }));
        expect(await screen.findByText('ไม่ผ่าน')).toBeInTheDocument();
        expect(submit).toHaveBeenCalledTimes(1);
    });

    it('shows "attempts used up" with retry disabled (L1.6)', async () => {
        const { fetcher } = makeFetcher({
            quiz: detail({ attempts: [{ attemptNo: 1, score: '40', passed: false, submittedAt: '2026-11-13T10:00:00.000Z' }] }),
            submit: { ok: true, status: 200, data: { attempt: { score: 33, passed: false, total: 3, correct: 1, attemptsUsed: 2, attemptsLeft: 0 } } },
        });
        setup({ fetcher });
        expect(await screen.findByText('1 จาก 2 ครั้ง')).toBeInTheDocument();
        await startQuiz();
        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ส่งคำตอบเลย' }));
        expect(await screen.findByRole('button', { name: 'ทำอีกครั้ง · ครบ 2 ครั้งแล้ว' })).toBeDisabled();
        expect(screen.getByRole('link', { name: 'กลับไปที่คอร์ส' })).toHaveAttribute('href', '/courses/50');
    });

    it('blocks the start when the attempts are used up at the intro', async () => {
        const { fetcher } = makeFetcher({ quiz: detail({ attempts: [{ attemptNo: 1, score: '40', submittedAt: '2026-11-13T10:00:00.000Z' }, { attemptNo: 2, score: '50', submittedAt: '2026-11-13T11:00:00.000Z' }] }) });
        setup({ fetcher });
        expect(await screen.findByRole('button', { name: 'ใช้สิทธิ์ครบ 2 ครั้งแล้ว' })).toBeDisabled();
        expect(screen.getByText('0 จาก 2 ครั้ง')).toBeInTheDocument();
    });

    it('auto-submits when the time runs out and says so (L1.7)', async () => {
        jest.useFakeTimers({ now: Date.parse('2026-11-14T07:20:00.000Z') });
        const submit = jest.fn(() => ({ ok: true, status: 200, data: { attempt: { score: 33, passed: false, total: 3, correct: 1, attemptsUsed: 1, attemptsLeft: 1 } } }));
        const { fetcher } = makeFetcher({ quiz: detail({ timeLimit: 1 }), submit });
        setup({ fetcher });
        fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await screen.findByRole('heading', { name: 'สูตรใดใช้หาผลรวม' });
        fireEvent.click(screen.getByLabelText('=SUM(A1:A10)'));
        await act(async () => {
            jest.advanceTimersByTime(30_000);
        });
        expect(screen.getByText('เหลือเวลา 00:30')).toBeInTheDocument();
        expect(submit).not.toHaveBeenCalled();
        await act(async () => {
            jest.advanceTimersByTime(31_000);
        });
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
        expect(await screen.findByText('หมดเวลา ระบบส่งคำตอบให้อัตโนมัติแล้ว ตอบไว้ 1 ข้อ ส่วนอีก 2 ข้อนับเป็นไม่ได้ตอบ')).toBeInTheDocument();
        expect(screen.getByText(/\(หมดเวลา\)/)).toBeInTheDocument();
    });

    it('announces the remaining time politely at the 1 minute mark, not every second', async () => {
        jest.useFakeTimers({ now: Date.parse('2026-11-14T07:20:00.000Z') });
        const { fetcher } = makeFetcher({ quiz: detail({ timeLimit: 2 }) });
        setup({ fetcher });
        fireEvent.click(await screen.findByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        await screen.findByRole('heading', { name: 'สูตรใดใช้หาผลรวม' });
        const region = document.querySelector('p[aria-live="polite"]');
        await act(async () => {
            jest.advanceTimersByTime(10_000);
        });
        expect(region).toHaveTextContent('');
        await act(async () => {
            jest.advanceTimersByTime(51_000);
        });
        expect(region).toHaveTextContent('เหลือเวลา 1 นาที');
    });

    it('shows the server time-out outcome without a score', async () => {
        const { fetcher } = makeFetcher({ submit: { ok: false, status: 409, data: { code: 'TIME_LIMIT_EXCEEDED', attempt: { timedOut: true, attemptsUsed: 1, attemptsLeft: 1 } }, error: { code: 'HTTP_409', message: 'x' } } });
        setup({ fetcher });
        await startQuiz();
        fireEvent.click(within(screen.getByRole('navigation', { name: 'รายการข้อสอบ' })).getByRole('button', { name: 'ส่งคำตอบ' }));
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ส่งคำตอบเลย' }));
        expect(await screen.findByText('ส่งคำตอบหลังหมดเวลา ระบบบันทึกครั้งนี้เป็นการหมดเวลาและไม่นับคะแนน')).toBeInTheDocument();
        expect(screen.queryByText(/ตอบถูก/)).not.toBeInTheDocument();
    });

    it('warns before unload while an attempt is unsent', async () => {
        const { fetcher } = makeFetcher();
        setup({ fetcher });
        await startQuiz();
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });
});
