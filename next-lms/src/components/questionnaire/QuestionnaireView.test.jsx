/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

import { ToastProvider } from '@/components/ui/Toast';
import QuestionnaireView from './QuestionnaireView';
import { buildAnswers, missingFromError, pickCourseCertificate, sanitizeQuestionnaire } from './logic';

const COURSE = { id: 53, title: 'PDPA ภาคปฏิบัติ' };
const RAW = {
    status: 'AVAILABLE',
    requiredForCertificate: true,
    questionnaire: {
        id: 1,
        title: 'แบบประเมิน',
        enabled: true,
        sections: [
            {
                id: 1,
                title: 'ประเมินคอร์ส',
                questions: [
                    { id: 1, type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด', options: [] },
                    { id: 2, type: 'SCALE', text: 'ผู้สอนอธิบายชัดเจน', required: true, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด', options: [] },
                    { id: 4, type: 'CHOICE', text: 'คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่', required: true, options: [{ id: 41, label: 'แนะนำแน่นอน' }, { id: 42, label: 'ไม่แนะนำ' }] },
                    { id: 5, type: 'TEXT', text: 'สิ่งที่อยากให้ปรับปรุง', required: false, options: [] },
                    { id: 6, type: 'HTML', text: '<b>x</b>', required: false },
                ],
            },
        ],
    },
};
const DATA = sanitizeQuestionnaire(RAW);

function setup({ status = 'AVAILABLE', fetcher = jest.fn() } = {}) {
    render(
        <ToastProvider>
            <QuestionnaireView course={COURSE} status={status} questionnaire={status === 'AVAILABLE' ? DATA.questionnaire : null} fetcher={fetcher} />
        </ToastProvider>,
    );
    return fetcher;
}

describe('questionnaire logic', () => {
    it('allow-lists the payload and drops unknown question types', () => {
        expect(DATA.status).toBe('AVAILABLE');
        expect(DATA.questionnaire.sections[0].questions.map((q) => q.id)).toEqual([1, 2, 4, 5]);
        expect(sanitizeQuestionnaire({ status: 'WHATEVER' }).status).toBeNull();
    });

    it('builds the POST body from answered questions only', () => {
        expect(buildAnswers(DATA.questionnaire, { 1: 4, 2: 9, 4: 41, 5: '  ดีมาก  ' })).toEqual([
            { questionId: 1, scaleValue: 4 },
            { questionId: 4, optionId: 41 },
            { questionId: 5, textValue: 'ดีมาก' },
        ]);
        expect(buildAnswers(DATA.questionnaire, { 5: '   ' })).toEqual([]);
    });

    it('maps REQUIRED_UNANSWERED to page questions in page order', () => {
        const result = { ok: false, status: 400, data: { error: { code: 'REQUIRED_UNANSWERED', field: '4' }, missing: [4, 2, 999] }, error: { code: 'REQUIRED_UNANSWERED', field: '4' } };
        expect(missingFromError(DATA.questionnaire, result)).toEqual({ code: 'REQUIRED_UNANSWERED', missing: [2, 4], focusId: 2 });
        expect(missingFromError(DATA.questionnaire, { error: { code: 'INVALID_OPTION' } }).missing).toEqual([]);
    });

    it('picks only this course issued certificate', () => {
        const items = [
            { status: 'issued', courseId: 99, verifyCode: 'A' },
            { status: 'pending', courseId: 53, verifyCode: 'B' },
            { status: 'issued', courseId: 53, verifyCode: 'C', courseName: 'PDPA', recipientName: 'มานี', issuedAt: '2026-11-13T00:00:00.000Z' },
        ];
        expect(pickCourseCertificate(items, 53)).toEqual({ code: 'C', courseName: 'PDPA', recipientName: 'มานี', issuedAt: '2026-11-13T00:00:00.000Z' });
        expect(pickCourseCertificate([], 53)).toBeNull();
    });
});

describe('QuestionnaireView', () => {
    it('renders sections, required markers and the 1–5 scale with end labels (L2.1)', () => {
        setup();
        expect(screen.getByRole('heading', { level: 1, name: 'แบบสอบถามหลังเรียน · PDPA ภาคปฏิบัติ' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: 'ประเมินคอร์ส' })).toBeInTheDocument();
        const scale = screen.getByRole('radiogroup', { name: 'เนื้อหาเข้าใจง่าย' });
        expect(within(scale).getByRole('radio', { name: '1 — น้อยที่สุด' })).toBeInTheDocument();
        expect(within(scale).getByRole('radio', { name: '5 — มากที่สุด' })).toBeInTheDocument();
        expect(screen.getAllByText('*')).toHaveLength(3);
        expect(screen.getByPlaceholderText('พิมพ์ความเห็นของคุณ')).toHaveAttribute('maxLength', '2000');
        expect(screen.queryByText('<b>x</b>')).not.toBeInTheDocument();
    });

    it('scale radios share one name so arrow keys move within the question', () => {
        setup();
        const radios = screen.getAllByRole('radio').filter((r) => r.getAttribute('name') === 'qn-1');
        expect(radios).toHaveLength(5);
        fireEvent.click(radios[3]);
        expect(radios[3]).toBeChecked();
        fireEvent.click(radios[1]);
        expect(radios[1]).toBeChecked();
        expect(radios[3]).not.toBeChecked();
    });

    it('highlights the questions the server says are missing and focuses the first (L2.3)', async () => {
        const fetcher = jest.fn().mockResolvedValue({
            ok: false,
            status: 400,
            data: { error: { code: 'REQUIRED_UNANSWERED', field: '2' }, missing: [2, 4] },
            error: { code: 'REQUIRED_UNANSWERED', field: '2', message: 'ข้อมูลไม่ถูกต้อง' },
        });
        const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(); return 0; });
        Element.prototype.scrollIntoView = jest.fn();
        setup({ fetcher });
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'เนื้อหาเข้าใจง่าย' })).getByRole('radio', { name: '4' }));
        fireEvent.click(screen.getByRole('button', { name: 'ส่งแบบสอบถาม' }));
        expect(await screen.findByText('กรุณาเลือกคะแนน')).toBeInTheDocument();
        expect(screen.getByText('กรุณาเลือกคำตอบ')).toBeInTheDocument();
        expect(screen.getByText('ยังไม่ได้ตอบคำถามที่ต้องตอบ 2 ข้อ')).toBeInTheDocument();
        await waitFor(() => expect(document.activeElement).toBe(within(screen.getByRole('radiogroup', { name: 'ผู้สอนอธิบายชัดเจน' })).getByRole('radio', { name: '1 — น้อยที่สุด' })));
        expect(fetcher).toHaveBeenCalledWith('/api/courses/53/questionnaire', { method: 'POST', body: { answers: [{ questionId: 1, scaleValue: 4 }] } });
        // Answering clears the error for that question.
        fireEvent.click(screen.getAllByRole('radio').filter((r) => r.getAttribute('name') === 'qn-2')[4]);
        expect(screen.queryByText('กรุณาเลือกคะแนน')).not.toBeInTheDocument();
        raf.mockRestore();
    });

    it('locks double submits and shows the thank-you with the certificate link when ready (L2.2)', async () => {
        let resolve;
        const fetcher = jest.fn((path) => {
            if (path === '/api/certificates') return Promise.resolve({ ok: true, status: 200, data: [{ status: 'issued', courseId: 53, verifyCode: 'GSU-1', courseName: 'PDPA ภาคปฏิบัติ', recipientName: 'ปิติ รีวิว' }] });
            return new Promise((r) => { resolve = r; });
        });
        setup({ fetcher });
        const button = screen.getByRole('button', { name: 'ส่งแบบสอบถาม' });
        fireEvent.click(button);
        fireEvent.click(button);
        fireEvent.submit(button.closest('form'));
        expect(fetcher.mock.calls.filter(([p]) => p.endsWith('/questionnaire'))).toHaveLength(1);
        await act(async () => resolve({ ok: true, status: 200, data: { ok: true, certificateReady: true } }));
        expect(await screen.findByRole('heading', { name: 'ขอบคุณสำหรับความเห็น' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูใบประกาศของฉัน' })).toHaveAttribute('href', '/certificates');
        expect(await screen.findByRole('link', { name: 'ใบประกาศคอร์ส PDPA ภาคปฏิบัติ' })).toHaveAttribute('href', '/certificates/GSU-1');
    });

    it('without a released certificate the thank-you leads back to the course', async () => {
        const fetcher = jest.fn().mockResolvedValue({ ok: true, status: 200, data: { ok: true, certificateReady: false } });
        setup({ fetcher });
        fireEvent.click(screen.getByRole('button', { name: 'ส่งแบบสอบถาม' }));
        expect(await screen.findByRole('heading', { name: 'ขอบคุณสำหรับความเห็น' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'ดูใบประกาศของฉัน' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปที่คอร์ส' })).toHaveAttribute('href', '/courses/53');
    });

    it('ALREADY_ANSWERED from the page or from a racing submit shows L2.4', async () => {
        const fetcher = jest.fn().mockResolvedValue({ ok: true, status: 200, data: [] });
        setup({ status: 'ALREADY_ANSWERED', fetcher });
        expect(screen.getByRole('heading', { name: 'คุณตอบแบบสอบถามนี้แล้ว' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูใบประกาศของฉัน' })).toBeInTheDocument();
    });

    it('a 409 ALREADY_ANSWERED on submit switches to L2.4', async () => {
        const fetcher = jest.fn((path) => (path === '/api/certificates'
            ? Promise.resolve({ ok: true, status: 200, data: [] })
            : Promise.resolve({ ok: false, status: 409, error: { code: 'ALREADY_ANSWERED', message: 'x' } })));
        setup({ fetcher });
        fireEvent.click(screen.getByRole('button', { name: 'ส่งแบบสอบถาม' }));
        expect(await screen.findByRole('heading', { name: 'คุณตอบแบบสอบถามนี้แล้ว' })).toBeInTheDocument();
    });

    it('NOT_ELIGIBLE explains and links back to the course', () => {
        setup({ status: 'NOT_ELIGIBLE' });
        expect(screen.getByRole('heading', { name: 'ทำแบบสอบถามได้หลังเรียนจบคอร์ส' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปที่คอร์ส' })).toHaveAttribute('href', '/courses/53');
        expect(screen.queryByRole('link', { name: 'ดูใบประกาศของฉัน' })).not.toBeInTheDocument();
    });

    it('other errors go to a toast in Thai; the form stays', async () => {
        const fetcher = jest.fn().mockResolvedValue({ ok: false, status: 429, error: { code: 'RATE_LIMITED', message: 'x' } });
        setup({ fetcher });
        fireEvent.click(screen.getByRole('button', { name: 'ส่งแบบสอบถาม' }));
        expect(await screen.findByText('ส่งบ่อยเกินไป รอสักครู่แล้วลองอีกครั้ง')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ส่งแบบสอบถาม' })).toBeEnabled();
    });
});
