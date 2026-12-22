/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiFetch } from '@/lib/client/apiFetch';
import AiPanel from './AiPanel';
import useChat from './useChat';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const context = { intent: 'course_detail', courseTitle: 'คอร์ส', lessonTitle: 'คลิป' };
const getContext = () => ({ context, duration: 240, time: 250, line: 'บรรทัดที่เล่นอยู่' });

function Harness({ onSeek = jest.fn() }) {
    const chat = useChat(getContext);
    return <AiPanel chat={chat} onSeek={onSeek} />;
}

const answer = (content) => ({ ok: true, status: 200, data: { content, meta: { provider: 'stub' } } });

beforeEach(() => {
    apiFetch.mockReset();
    window.HTMLElement.prototype.scrollTo = jest.fn();
});
afterEach(() => jest.useRealTimers());

describe('<AiPanel>', () => {
    it('starts empty with the three suggested questions and the footnote', () => {
        render(<Harness />);
        const group = screen.getByRole('group', { name: 'คำถามแนะนำ' });
        expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['สรุปคลิปนี้', 'อธิบายช่วงนี้อีกครั้ง', 'ขอแบบฝึกหัด']);
        expect(screen.getByText('คำตอบจาก AI อาจคลาดเคลื่อน')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ส่งคำถาม' })).toBeDisabled();
    });

    it('a suggestion is sent as the question, with the playhead and context; the answer shows its cited times', async () => {
        const user = userEvent.setup();
        let release;
        apiFetch.mockImplementation(() => new Promise((resolve) => {
            release = () => resolve(answer('คลิปนี้มี 3 ขั้น\n\nเลือกช่วงข้อมูล (00:51) แล้วตั้งกฎ (02:12)'));
        }));
        const onSeek = jest.fn();
        render(<Harness onSeek={onSeek} />);
        await user.click(screen.getByRole('button', { name: 'สรุปคลิปนี้' }));
        expect(screen.getByText('กำลังหาคำตอบ')).toBeInTheDocument();
        const [path, options] = apiFetch.mock.calls[0];
        expect(path).toBe('/api/chat');
        expect(options.method).toBe('POST');
        expect(options.body.context).toEqual(context);
        expect(options.body.messages).toHaveLength(1);
        expect(options.body.messages[0].role).toBe('user');
        expect(options.body.messages[0].content).toMatch(/^สรุปคลิปนี้\n\n\(ผู้เรียนกำลังดูคลิปนี้ที่เวลา 04:10: "บรรทัดที่เล่นอยู่"/);
        await act(async () => release());
        expect(await screen.findByText(/เลือกช่วงข้อมูล \(00:51\)/)).toBeInTheDocument();
        // the asked suggestion is gone, the others stay
        expect(screen.queryByRole('button', { name: 'สรุปคลิปนี้' })).toBeNull();
        await user.click(screen.getByRole('button', { name: 'ไปที่ 02:12' }));
        expect(onSeek).toHaveBeenCalledWith(132);
        expect(screen.getByRole('button', { name: 'ไปที่ 00:51' })).toBeInTheDocument();
    });

    it('answers and questions never become HTML', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue(answer('<img src=x onerror="window.__pwned=1"> **ตัวหนา** [ลิงก์](javascript:alert(1))'));
        const { container } = render(<Harness />);
        await user.type(screen.getByLabelText('พิมพ์คำถาม'), '<b>hi</b>');
        await user.click(screen.getByRole('button', { name: 'ส่งคำถาม' }));
        await screen.findByText(/ตัวหนา/);
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('b')).toBeNull();
        expect(container.querySelector('a[href^="javascript"]')).toBeNull();
        expect(window.__pwned).toBeUndefined();
        expect(screen.getByText('<b>hi</b>', { exact: false })).toBeInTheDocument();
    });

    it('B4.2: the AI does not answer → "ตอบไม่ได้ในตอนนี้ ระบบ AI ไม่ตอบกลับ" and "ถามอีกครั้ง" asks again', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 503, data: null, error: { status: 503, code: 'INTERNAL_ERROR', message: 'AI ยังไม่ได้ตั้งค่า กรุณาติดต่อผู้ดูแลระบบ' } });
        render(<Harness />);
        await user.click(screen.getByRole('button', { name: 'ขอแบบฝึกหัด' }));
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('ตอบไม่ได้ในตอนนี้ ระบบ AI ไม่ตอบกลับ')).toBeInTheDocument();
        apiFetch.mockResolvedValueOnce(answer('แบบฝึกหัด 1'));
        await user.click(within(alert).getByRole('button', { name: 'ถามอีกครั้ง' }));
        expect(await screen.findByText('แบบฝึกหัด 1')).toBeInTheDocument();
        expect(apiFetch).toHaveBeenCalledTimes(2);
        expect(apiFetch.mock.calls[1][1].body.messages).toHaveLength(1);
        expect(screen.getAllByText('ขอแบบฝึกหัด')).toHaveLength(1);
    });

    it('rate limited: the backend message, sending blocked until the cooldown ends', async () => {
        jest.useFakeTimers();
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        apiFetch.mockResolvedValueOnce({ ok: false, status: 429, data: null, error: { status: 429, code: 'RATE_LIMITED', message: 'ส่งข้อความถี่เกินไป กรุณารอสักครู่' } });
        render(<Harness />);
        await user.click(screen.getByRole('button', { name: 'สรุปคลิปนี้' }));
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('ส่งข้อความถี่เกินไป กรุณารอสักครู่')).toBeInTheDocument();
        const again = within(alert).getByRole('button', { name: 'ถามอีกครั้ง' });
        expect(again).toBeDisabled();
        expect(screen.getByRole('button', { name: 'อธิบายช่วงนี้อีกครั้ง' })).toBeDisabled();
        await act(async () => {
            jest.advanceTimersByTime(60000);
        });
        await waitFor(() => expect(again).toBeEnabled());
    });

    it('another error keeps the backend message', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 400, data: null, error: { status: 400, code: 'HTTP_400', message: 'Message content is required' } });
        render(<Harness />);
        await user.click(screen.getByRole('button', { name: 'สรุปคลิปนี้' }));
        expect(await screen.findByText('Message content is required')).toBeInTheDocument();
    });
});
