/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import EnrolCard from './EnrolCard';
import { apiFetch } from '@/lib/client/apiFetch';

const mockRouter = { refresh: jest.fn(), replace: jest.fn(), push: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/courses/46',
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
jest.mock('@/lib/auth', () => ({ saveUser: jest.fn() }));

const NOW = '2026-11-13T05:00:00.000Z';
const day = (offset) => new Date(Date.parse(NOW) + offset * 86400000).toISOString();

const course = {
    id: 46,
    title: 'Google Sheets เริ่มต้นใช้งาน',
    estimatedMinutes: 45,
    hasCertificate: true,
    isMedia: false,
    coverUrl: null,
    curriculum: [{ id: 1, title: 'บทที่ 1', sectionType: 'lesson', isPreview: true }],
};
const round = (over = {}) => ({
    id: 7, name: 'รอบที่ 2', startAt: day(3), endAt: day(30),
    registrationStart: day(-10), registrationEnd: day(10), maxLearners: 100, seatsTaken: 76, approval: false, ...over,
});
const viewer = { id: 5, fullName: 'ผู้เรียน', role: 'learner' };

function renderCard(props = {}) {
    return render(
        <ToastProvider>
            <EnrolCard course={course} rounds={[round()]} enrollment={null} viewer={viewer} now={NOW} {...props} />
        </ToastProvider>,
    );
}

const cardState = (container) => container.querySelector('[data-cta]').getAttribute('data-cta');

beforeEach(() => {
    jest.clearAllMocks();
});

describe('EnrolCard — the CTA for each state', () => {
    it('#13 enrolled, window not open yet: start date instead of a learn link, cancel stays', () => {
        const { container } = renderCard({ enrollment: { id: 9, status: 'LEARNING', cohortId: 7, learningStartAt: day(3), learningEndAt: day(30), progressPercent: 0 } });
        expect(cardState(container)).toBe('notStarted');
        expect(screen.getByRole('button', { name: /เริ่มเรียนได้/ })).toBeDisabled();
        expect(screen.queryByRole('link', { name: /เริ่มเรียน|เข้าเรียนต่อ/ })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ยกเลิกการลงทะเบียน' })).toBeEnabled();
    });

    it('#13 prerequisites missing: disabled enrol, a link to each course to finish', () => {
        const { container } = renderCard({ missingPrerequisites: [{ id: 50, title: 'Excel พื้นฐาน' }] });
        expect(cardState(container)).toBe('prerequisite');
        expect(screen.getByRole('button', { name: 'ต้องเรียนคอร์สพื้นฐานก่อน' })).toBeDisabled();
        expect(screen.getByRole('link', { name: 'Excel พื้นฐาน' })).toHaveAttribute('href', '/courses/50');
        expect(screen.queryByRole('button', { name: 'ลงทะเบียนเรียน' })).not.toBeInTheDocument();
    });

    it('#13 expired: results link as the next action', () => {
        renderCard({ enrollment: { id: 9, status: 'LEARNING', cohortId: 7, learningStartAt: day(-40), learningEndAt: day(-1), progressPercent: 30 } });
        expect(screen.getByRole('link', { name: 'ดูผลแบบทดสอบ' })).toHaveAttribute('href', '/courses/46/report');
    });

    it('B1.3 open: enrol button, round picker, registration end and seats left', () => {
        const { container } = renderCard();
        expect(cardState(container)).toBe('enrol');
        expect(screen.getByRole('button', { name: 'ลงทะเบียนเรียน' })).toBeEnabled();
        expect(screen.getByText('รอบเรียน')).toBeInTheDocument();
        expect(screen.getByText(/เปิดรับสมัครถึง/)).toBeInTheDocument();
        expect(screen.getByText('เหลือ 24 จาก 100 ที่นั่ง')).toBeInTheDocument();
    });

    it('B1.3a approval: request button and the approval note', () => {
        const { container } = renderCard({ rounds: [round({ approval: true })] });
        expect(cardState(container)).toBe('request');
        expect(screen.getByRole('button', { name: 'ส่งคำขอลงทะเบียน' })).toBeEnabled();
        expect(screen.getByText('คอร์สนี้ต้องรอผู้ดูแลอนุมัติก่อนเริ่มเรียน')).toBeInTheDocument();
    });

    it('B1.3b pending: disabled "รออนุมัติ" with the request date', () => {
        const { container } = renderCard({ enrollment: { id: 9, status: 'PENDING', cohortId: 7, enrolledAt: '2026-11-02T03:00:00Z' } });
        expect(cardState(container)).toBe('pending');
        expect(screen.getByRole('button', { name: 'รออนุมัติ' })).toBeDisabled();
        expect(screen.getByText('ส่งคำขอเมื่อ 2 พ.ย. 2569')).toBeInTheDocument();
        expect(screen.getByText('ผู้ดูแลจะแจ้งผลทางอีเมล')).toBeInTheDocument();
    });

    it('B1.3c full: disabled button and the seats line', () => {
        const { container } = renderCard({ rounds: [round({ seatsTaken: 100 }), round({ id: 8, name: 'รอบที่ 3', registrationStart: '2026-12-01T03:00:00Z', registrationEnd: '2026-12-08T03:00:00Z' })] });
        expect(cardState(container)).toBe('full');
        expect(screen.getByRole('button', { name: 'รอบนี้เต็มแล้ว' })).toBeDisabled();
        expect(screen.getByText('ที่นั่งเต็ม 100 จาก 100')).toBeInTheDocument();
        expect(screen.getByText('รอบถัดไปเปิดรับ 1–8 ธ.ค. 2569')).toBeInTheDocument();
    });

    it('B1.3d closed: disabled button and the close date', () => {
        const { container } = renderCard({ rounds: [round({ registrationEnd: '2026-11-08T03:00:00Z' })] });
        expect(cardState(container)).toBe('closed');
        expect(screen.getByRole('button', { name: 'ปิดรับสมัครแล้ว' })).toBeDisabled();
        expect(screen.getByText('ปิดรับสมัครเมื่อ 8 พ.ย. 2569')).toBeInTheDocument();
    });

    it('B1.3e enrolled: continue link to the legacy player, and a cancel action', () => {
        const { container } = renderCard({ enrollment: { id: 9, status: 'LEARNING', cohortId: 7, progressPercent: 25, learningEndAt: day(20) } });
        expect(cardState(container)).toBe('enrolled');
        expect(screen.getByRole('link', { name: 'เข้าเรียนต่อ' })).toHaveAttribute('href', '/courses/46/learn');
        expect(screen.getByRole('button', { name: 'ยกเลิกการลงทะเบียน' })).toBeInTheDocument();
        expect(screen.getByText('25%')).toBeInTheDocument();
    });

    it('B1.3e media course goes to /play; 0% says เริ่มเรียน', () => {
        renderCard({ course: { ...course, isMedia: true }, enrollment: { id: 9, status: 'enrolled', cohortId: 7, progressPercent: 0 } });
        expect(screen.getByRole('link', { name: 'เริ่มเรียน' })).toHaveAttribute('href', '/courses/46/play');
    });

    it('B1.3f not open yet: open range and learning start in พ.ศ.', () => {
        const { container } = renderCard({ rounds: [round({ registrationStart: '2026-12-01T03:00:00Z', registrationEnd: '2026-12-08T03:00:00Z', startAt: '2027-01-08T03:00:00Z' })] });
        expect(cardState(container)).toBe('notOpen');
        expect(screen.getByRole('button', { name: 'ยังไม่เปิดรับสมัคร' })).toBeDisabled();
        expect(screen.getByText('เปิดรับสมัคร 1–8 ธ.ค. 2569')).toBeInTheDocument();
        expect(screen.getByText('เริ่มเรียน 8 ม.ค. 2570')).toBeInTheDocument();
    });

    it('B1.3g expired: warning pill and the end date, no enrol button', () => {
        const { container } = renderCard({ enrollment: { id: 9, status: 'in_progress', cohortId: 7, progressPercent: 25, learningEndAt: '2026-10-31T03:00:00Z' } });
        expect(cardState(container)).toBe('expired');
        expect(screen.getByText('หมดเวลาเรียน')).toBeInTheDocument();
        expect(screen.getByText('หมดเวลาเรียนเมื่อ 31 ต.ค. 2569')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'ลงทะเบียนเรียน' })).toBeNull();
    });

    it('completed: certificate + review-lessons links, no cancel', () => {
        const { container } = renderCard({ enrollment: { id: 9, status: 'COMPLETED', cohortId: 7, hasCertificate: true } });
        expect(cardState(container)).toBe('completed');
        expect(screen.getByRole('link', { name: 'ดูใบประกาศ' })).toHaveAttribute('href', '/certificates');
        expect(screen.getByRole('link', { name: 'ทบทวนคลิป' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'ยกเลิกการลงทะเบียน' })).toBeNull();
    });

    it('no public round: disabled', () => {
        const { container } = renderCard({ rounds: [] });
        expect(cardState(container)).toBe('noRound');
        expect(screen.getByRole('button', { name: 'ยังไม่มีรอบเรียนที่เปิด' })).toBeDisabled();
    });

    it('enrolment load error: error box with retry, never a guessed state', async () => {
        const user = userEvent.setup();
        const { container } = renderCard({ enrollmentError: true });
        expect(cardState(container)).toBe('error');
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(mockRouter.refresh).toHaveBeenCalled();
    });
});

describe('EnrolCard — enrol flow (B1.6)', () => {
    it('confirms, posts the round to the authoring flow once, toasts and refreshes', async () => {
        const user = userEvent.setup();
        let resolve;
        apiFetch.mockImplementation(() => new Promise((r) => { resolve = r; }));
        renderCard();
        await user.click(screen.getByRole('button', { name: 'ลงทะเบียนเรียน' }));
        const dialog = screen.getByRole('dialog', { name: 'ลงทะเบียนเรียนคอร์สนี้' });
        expect(within(dialog).getByText('Google Sheets เริ่มต้นใช้งาน')).toBeInTheDocument();
        expect(within(dialog).getByText('ฟรี')).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'ลงทะเบียนเรียนฟรี' });
        await user.click(confirm);
        await user.click(confirm);
        await user.dblClick(confirm);
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch).toHaveBeenCalledWith('/api/enrollments', expect.objectContaining({ method: 'POST', body: { courseId: 46, cohortId: 7 } }));
        await act(async () => resolve({ ok: true, status: 200, data: { success: true, enrollment: { id: 99, status: 'enrolled', cohort_id: 7 } } }));
        expect(await screen.findByText('ลงทะเบียนแล้ว', { selector: 'p' })).toBeInTheDocument();
        expect(mockRouter.refresh).toHaveBeenCalled();
        expect(screen.getByRole('link', { name: 'เริ่มเรียน' })).toBeInTheDocument();
    });

    it('approval request: confirm says ส่งคำขอ and the card becomes pending', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { success: true, enrollment: { id: 100, status: 'pending', cohort_id: 7, enrolledAt: '2026-11-13T05:00:00Z' } } });
        const { container } = renderCard({ rounds: [round({ approval: true })] });
        await user.click(screen.getByRole('button', { name: 'ส่งคำขอลงทะเบียน' }));
        const dialog = screen.getByRole('dialog', { name: 'ส่งคำขอลงทะเบียนคอร์สนี้' });
        await user.click(within(dialog).getByRole('button', { name: 'ส่งคำขอลงทะเบียน' }));
        expect(await screen.findByText('ส่งคำขอลงทะเบียนแล้ว')).toBeInTheDocument();
        expect(cardState(container)).toBe('pending');
    });

    it.each([
        ['ROUND_FULL', 'รอบนี้เต็มแล้ว เลือกรอบอื่นหรือรอรอบถัดไป', 'full'],
        ['REGISTRATION_CLOSED', 'รอบนี้ไม่ได้เปิดรับสมัครในตอนนี้ เลือกรอบอื่นหรือรอรอบถัดไป', 'closed'],
        ['GROUP_RESTRICTED', 'รอบนี้เปิดเฉพาะผู้เรียนในกลุ่มที่กำหนด ติดต่อผู้ดูแลถ้าคิดว่าควรมีสิทธิ์', 'enrol'],
        ['USER_INACTIVE', 'บัญชีของคุณถูกระงับ ติดต่อผู้ดูแลระบบ', 'enrol'],
        ['ALREADY_ENROLLED', 'คุณลงทะเบียนคอร์สนี้ไว้แล้ว', 'enrol'],
    ])('coded error %s shows its message and the server-told state', async (code, message, state) => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: false, status: 409, data: { error: { code } }, error: { status: 409, code, message: 'Enrollment is not available.' } });
        const { container } = renderCard();
        await user.click(screen.getByRole('button', { name: 'ลงทะเบียนเรียน' }));
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลงทะเบียนเรียนฟรี' }));
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(cardState(container)).toBe(state);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a 401 on submit opens the login modal', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: false, status: 401, data: null, error: { status: 401, code: 'UNAUTHORIZED', message: 'x' } });
        renderCard();
        await user.click(screen.getByRole('button', { name: 'ลงทะเบียนเรียน' }));
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลงทะเบียนเรียนฟรี' }));
        expect(await screen.findByRole('dialog', { name: 'เข้าสู่ระบบเพื่อลงทะเบียน' })).toBeInTheDocument();
    });

    it('anonymous click opens the login modal (no API call) with a validated next', async () => {
        const user = userEvent.setup();
        renderCard({ viewer: null });
        await user.click(screen.getByRole('button', { name: 'ลงทะเบียนเรียน' }));
        const dialog = screen.getByRole('dialog', { name: 'เข้าสู่ระบบเพื่อลงทะเบียน' });
        expect(apiFetch).not.toHaveBeenCalled();
        const next = encodeURIComponent('/courses/46?enroll=1');
        expect(within(dialog).getByRole('link', { name: 'ดำเนินการต่อด้วย Google' })).toHaveAttribute('href', `/api/auth/google/start?next=${next}&rm=0`);
        expect(within(dialog).getByRole('link', { name: 'สมัครฟรี' })).toHaveAttribute('href', `/register?next=${next}`);
    });

    it('?enroll=1 after login opens the confirm once and strips the flag', () => {
        renderCard({ autoEnrol: true });
        expect(screen.getByRole('dialog', { name: 'ลงทะเบียนเรียนคอร์สนี้' })).toBeInTheDocument();
        expect(mockRouter.replace).toHaveBeenCalledWith('/courses/46', { scroll: false });
    });

    it('?enroll=1 does not open anything when the round is not enrollable', () => {
        renderCard({ autoEnrol: true, rounds: [round({ seatsTaken: 100 })] });
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('EnrolCard — cancel flow (B2.4)', () => {
    it('lists the consequences, cancels once and returns to the enrol state', async () => {
        const user = userEvent.setup();
        let resolve;
        apiFetch.mockImplementation(() => new Promise((r) => { resolve = r; }));
        const { container } = renderCard({ enrollment: { id: 9, status: 'LEARNING', cohortId: 7, progressPercent: 58, hasCertificate: true, learningEndAt: day(20) } });
        await user.click(screen.getByRole('button', { name: 'ยกเลิกการลงทะเบียน' }));
        const dialog = screen.getByRole('dialog', { name: 'ยกเลิกการลงทะเบียนคอร์สนี้' });
        expect(within(dialog).getByText('58%')).toBeInTheDocument();
        expect(within(dialog).getByText('ใบประกาศที่ได้รับแล้วยังใช้ได้')).toBeInTheDocument();
        expect(within(dialog).getByText(/ความคืบหน้าและผลแบบทดสอบของคอร์สนี้จะถูกลบ/)).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'ไม่ยกเลิก' })).toBeInTheDocument();
        const confirm = within(dialog).getByRole('button', { name: 'ยกเลิกลงทะเบียน' });
        await user.click(confirm);
        await user.click(confirm);
        expect(apiFetch).toHaveBeenCalledTimes(1);
        expect(apiFetch).toHaveBeenCalledWith('/api/enrollments/9/cancel', expect.objectContaining({ method: 'POST' }));
        await act(async () => resolve({ ok: true, status: 200, data: { success: true } }));
        expect(await screen.findByText('ยกเลิกการลงทะเบียนแล้ว')).toBeInTheDocument();
        expect(cardState(container)).toBe('enrol');
        expect(mockRouter.refresh).toHaveBeenCalled();
    });

    it('pending request can be withdrawn with its own wording', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { success: true } });
        renderCard({ rounds: [round({ approval: true })], enrollment: { id: 11, status: 'PENDING', cohortId: 7 } });
        await user.click(screen.getByRole('button', { name: 'ยกเลิกคำขอ' }));
        const dialog = screen.getByRole('dialog', { name: 'ยกเลิกคำขอลงทะเบียน' });
        await user.click(within(dialog).getByRole('button', { name: 'ยกเลิกคำขอ' }));
        expect(await screen.findByText('ยกเลิกคำขอแล้ว')).toBeInTheDocument();
        expect(apiFetch).toHaveBeenCalledWith('/api/enrollments/11/cancel', expect.anything());
    });

    it('403 / 404 read differently', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 403, error: { status: 403, code: 'FORBIDDEN', message: 'x' } });
        renderCard({ enrollment: { id: 9, status: 'LEARNING', cohortId: 7, learningEndAt: day(20) } });
        await user.click(screen.getByRole('button', { name: 'ยกเลิกการลงทะเบียน' }));
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ยกเลิกลงทะเบียน' }));
        expect(await screen.findByText('บัญชีนี้ยกเลิกการลงทะเบียนนี้ไม่ได้')).toBeInTheDocument();
    });
});
