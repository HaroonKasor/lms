/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const router = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/assessment' }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
jest.mock('@/lib/auth', () => ({ saveUser: jest.fn() }));

import { apiFetch } from '@/lib/client/apiFetch';
import { ToastProvider } from '@/components/ui/Toast';
import AssessmentApp, { flowError, loginError } from './AssessmentApp';

const ASSESSMENT = {
    slug: 'office-skills-assessment',
    title: 'วัดระดับทักษะสำนักงาน',
    estimatedMinutes: 5,
    skills: [{ id: 1, name: 'Excel', sortOrder: 0 }, { id: 2, name: 'อีเมล', sortOrder: 1 }],
    questions: [
        { id: 11, skillId: 1, text: 'ข้อแรก', options: [{ id: 1, text: 'COUNT' }, { id: 2, text: 'SUM' }] },
        { id: 12, skillId: 2, text: 'ข้อสอง', options: [{ id: 3, text: 'ส่งทันที' }, { id: 4, text: 'ตรวจทาน' }] },
    ],
};
const SCORE = {
    skillScores: [{ skillId: 1, percent: 100, level: 'advanced' }, { skillId: 2, percent: 0, level: 'beginner' }],
    recommendation: { path: { id: 7, title: 'เส้นทางสำนักงาน', level: 'beginner' }, courses: [{ id: 50, title: 'Excel เพื่อการทำงาน', level: 'beginner' }] },
};

function setup(props = {}) {
    return render(
        <ToastProvider>
            <AssessmentApp assessment={ASSESSMENT} cards={[]} paths={[{ id: 7, courseCount: 4, estimatedMinutes: 245 }]} signedIn={false} {...props} />
        </ToastProvider>,
    );
}

async function answerAll() {
    fireEvent.click(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
    fireEvent.click(screen.getByRole('radio', { name: /SUM/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    fireEvent.click(screen.getByRole('radio', { name: /ตรวจทาน/ }));
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'ดูผล' }));
    });
}

beforeEach(() => {
    apiFetch.mockReset();
    router.refresh.mockReset();
});

describe('flow', () => {
    it('intro shows the real length; one question at a time; next waits for an answer; back keeps it', () => {
        setup();
        expect(screen.getByText('2 ข้อ ใช้เวลาประมาณ 5 นาที')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        expect(screen.getByText('ข้อ 1 จาก 2')).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'ข้อแรก' })).toHaveFocus();
        expect(screen.getByRole('button', { name: 'ถัดไป' })).toBeDisabled();
        fireEvent.click(screen.getByRole('radio', { name: /SUM/ }));
        fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
        expect(screen.getByText('ข้อ 2 จาก 2')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ข้อก่อนหน้า' }));
        expect(screen.getByRole('radio', { name: /SUM/ })).toBeChecked();
    });

    it('quitting midway asks first (B8.2b)', () => {
        setup();
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        fireEvent.click(screen.getByRole('radio', { name: /SUM/ }));
        fireEvent.click(screen.getByRole('button', { name: 'ออกจากแบบทดสอบ' }));
        const dialog = screen.getByRole('dialog', { name: 'ออกจากแบบทดสอบตอนนี้?' });
        expect(dialog).toHaveTextContent('ทำไปแล้ว 1 จาก 2 ข้อ ความคืบหน้าจะไม่ถูกบันทึก');
        fireEvent.click(within(dialog).getByRole('button', { name: 'ทำต่อ' }));
        expect(screen.getByRole('radio', { name: /SUM/ })).toBeChecked();
        fireEvent.click(screen.getByRole('button', { name: 'ออกจากแบบทดสอบ' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ออกจากแบบทดสอบ' }));
        expect(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' })).toBeInTheDocument();
    });

    it('anonymous: /score only, result unsaved, then sign in on the page and save (B8.3 → B8.4)', async () => {
        apiFetch.mockImplementation(async (url) => {
            if (url.endsWith('/score')) return { ok: true, status: 200, data: SCORE };
            if (url === '/api/auth/login') return { ok: true, status: 200, data: { success: true, user: { id: 3 } } };
            if (url.endsWith('/results')) return { ok: true, status: 201, data: { ...SCORE, id: 9 } };
            throw new Error(`unexpected ${url}`);
        });
        setup();
        await answerAll();
        expect(apiFetch).toHaveBeenCalledWith('/api/assessments/office-skills-assessment/score', {
            method: 'POST',
            body: { answers: [{ questionId: 11, optionId: 2 }, { questionId: 12, optionId: 4 }] },
        });
        expect(screen.getByRole('heading', { name: 'ผลวัดระดับของคุณ' })).toBeInTheDocument();
        expect(screen.getByText('ผลนี้ยังไม่ถูกบันทึก')).toBeInTheDocument();
        expect(screen.getByText('ดี')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Excel 100%' })).toBeInTheDocument();
        expect(screen.getByText('4 คอร์ส · 4 ชม. 5 น. · เริ่มต้น')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เริ่มเส้นทางนี้' })).toHaveAttribute('href', '/paths/7');
        expect(screen.getByRole('heading', { name: '1 คอร์สที่ควรเริ่มก่อน' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบเพื่อบันทึก' }));
        const dialog = screen.getByRole('dialog', { name: 'เข้าสู่ระบบเพื่อบันทึกผล' });
        fireEvent.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบด้วยอีเมล' }));
        fireEvent.change(within(dialog).getByLabelText(/ชื่อผู้ใช้หรืออีเมล/), { target: { value: 'demo-learner' } });
        fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: 'pw' } });
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบและบันทึกผล' }));
        });
        await waitFor(() => expect(screen.getAllByText('บันทึกผลแล้ว').length).toBeGreaterThan(0));
        expect(apiFetch).toHaveBeenCalledWith('/api/assessments/office-skills-assessment/results', expect.objectContaining({ method: 'POST' }));
        expect(router.refresh).not.toHaveBeenCalled(); // a shell swap would remount and drop the result
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'ผลวัดระดับของคุณ' })).toBeInTheDocument();
    });

    it('a wrong password keeps the dialog open and says so', async () => {
        apiFetch.mockImplementation(async (url) => {
            if (url.endsWith('/score')) return { ok: true, status: 200, data: SCORE };
            return { ok: false, status: 401, data: null, error: { status: 401, code: 'UNAUTHORIZED', message: 'x' } };
        });
        setup();
        await answerAll();
        fireEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบเพื่อบันทึก' }));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบด้วยอีเมล' }));
        fireEvent.change(within(dialog).getByLabelText(/ชื่อผู้ใช้หรืออีเมล/), { target: { value: 'a' } });
        fireEvent.change(within(dialog).getByLabelText(/รหัสผ่าน/), { target: { value: 'b' } });
        await act(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'เข้าสู่ระบบและบันทึกผล' }));
        });
        expect(await screen.findByText('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”')).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining('/results'), expect.anything());
    });

    it('signed in: finishing saves straight away with /results', async () => {
        apiFetch.mockResolvedValue({ ok: true, status: 201, data: SCORE });
        setup({ signedIn: true });
        await answerAll();
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch.mock.calls[0][0]).toBe('/api/assessments/office-skills-assessment/results');
        expect(screen.getByText('บันทึกผลแล้ว')).toBeInTheDocument();
    });

    it('a scoring failure shows a red box with retry', async () => {
        apiFetch.mockResolvedValueOnce({ ok: false, status: 429, data: null, error: { status: 429, code: 'RATE_LIMITED', message: 'RATE_LIMITED' } });
        apiFetch.mockResolvedValueOnce({ ok: true, status: 200, data: SCORE });
        setup();
        await answerAll();
        expect(screen.getByRole('alert')).toHaveTextContent('ส่งคำตอบบ่อยเกินไป');
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        });
        expect(screen.getByRole('heading', { name: 'ผลวัดระดับของคุณ' })).toBeInTheDocument();
    });

    it('never writes the answers to browser storage', async () => {
        const spy = jest.spyOn(Storage.prototype, 'setItem');
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: SCORE });
        setup();
        await answerAll();
        expect(spy.mock.calls.filter(([, value]) => /questionId|optionId|answers/.test(String(value)))).toEqual([]);
        spy.mockRestore();
    });

    it('an assessment with no questions shows the empty state', () => {
        setup({ assessment: { ...ASSESSMENT, questions: [] } });
        expect(screen.getByText('ยังไม่มีคำถามในแบบทดสอบนี้')).toBeInTheDocument();
    });

    it('renders question and option text as text, never HTML', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        setup({ assessment: { ...ASSESSMENT, questions: [{ id: 1, skillId: 1, text: evil, options: [{ id: 1, text: evil }] }] } });
        fireEvent.click(screen.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }));
        expect(screen.getAllByText(evil).length).toBe(2);
        expect(document.querySelector('img[onerror]')).toBeNull();
        expect(window.__pwned).toBeUndefined();
    });
});

describe('error text', () => {
    it('maps coded and legacy errors to Thai', () => {
        expect(flowError({ status: 400, error: { code: 'HTTP_400', message: 'INVALID_ANSWERS' } })).toMatch(/คำตอบไม่ตรง/);
        expect(flowError({ status: 500, error: { code: 'INTERNAL_ERROR' } })).toMatch(/ระบบขัดข้อง/);
        expect(flowError({ status: 0, error: { code: 'NETWORK_ERROR', message: 'offline' } })).toMatch(/ระบบขัดข้อง/);
        expect(loginError({ status: 403, error: { code: 'EMAIL_NOT_VERIFIED' } })).toMatch(/ยืนยันอีเมล/);
        expect(loginError({ status: 429, error: {} })).toBe('มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่');
        expect(loginError({ status: 500, error: { message: 'Internal server error' } })).toMatch(/ระบบขัดข้อง/);
    });
});
