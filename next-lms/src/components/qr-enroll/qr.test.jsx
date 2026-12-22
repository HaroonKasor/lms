/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn(), push: mockPush }), usePathname: () => '/enroll/qr/confirm' }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { course: { findFirst: jest.fn() }, cohorts: { findFirst: jest.fn() } } }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/session', () => ({ verifySessionToken: jest.fn() }));
jest.mock('@/lib/course-authoring/qr', () => ({ verifyRoundQrToken: jest.fn() }));
jest.mock('@/components/course-detail/data', () => ({ loadCourse: jest.fn(async () => ({ status: 'notFound' })), readEnrolmentFacts: jest.fn(async () => null) }));

import prisma from '@/lib/prisma';
import { verifySessionToken } from '@/lib/session';
import { verifyRoundQrToken } from '@/lib/course-authoring/qr';
import { loadCourse, readEnrolmentFacts } from '@/components/course-detail/data';
import QrEnrollView, { qrOutcome, returnHref, roundsFromError } from './QrEnrollView';
import { loadQrEnrolment, verifyQrToken } from './qrData';

const TOKEN = 'eyJraW5kIjoicm91bmQifQ.c2lnbmF0dXJl';
const COURSE = { id: 46n, title: 'Google Sheets เริ่มต้นใช้งาน', estimatedMinutes: 45, hasCertificate: true, coverImagePath: null, categories: { name: 'ทักษะสำนักงาน' } };

beforeEach(() => {
    jest.clearAllMocks();
    verifySessionToken.mockResolvedValue(null);
    verifyRoundQrToken.mockResolvedValue({ kind: 'round-qr-enroll', courseId: 46, cohortId: 46 });
    prisma.course.findFirst.mockResolvedValue(COURSE);
    prisma.cohorts.findFirst.mockResolvedValue({ id: 46n, name: 'รุ่น 1', start_at: new Date('2026-11-07'), end_at: new Date('2026-12-29') });
});

describe('token checks (server)', () => {
    it.each([
        ['not a token', 'nope'],
        ['too long', `${'a'.repeat(2100)}.b`],
        ['empty', ''],
    ])('%s is invalid without verifying', async (_, token) => {
        expect(await verifyQrToken(token)).toBeNull();
        expect(verifyRoundQrToken).not.toHaveBeenCalled();
    });

    it('expired or forged (verifier returns null) is invalid → L6.3', async () => {
        verifyRoundQrToken.mockResolvedValue(null);
        expect(await loadQrEnrolment(TOKEN)).toEqual({ state: 'invalid' });
        expect(prisma.course.findFirst).not.toHaveBeenCalled();
    });

    it('a signed token of another kind (e.g. a session) is invalid', async () => {
        verifySessionToken.mockResolvedValue({ uid: 38, kind: undefined });
        verifyRoundQrToken.mockResolvedValue(null);
        expect(await verifyQrToken(TOKEN)).toBeNull();
    });

    it('missing QR secret (the verifier throws) is invalid, not a crash', async () => {
        verifyRoundQrToken.mockRejectedValue(new Error('ROUND_QR_SIGNING_SECRET_MISSING'));
        expect(await loadQrEnrolment(TOKEN)).toEqual({ state: 'invalid' });
    });

    it('course and round come from the signed ids, scoped to the organisation and course', async () => {
        const result = await loadQrEnrolment(TOKEN);
        expect(prisma.course.findFirst.mock.calls[0][0].where).toEqual({ id: 46, organization_id: 8, deletedAt: null });
        expect(prisma.cohorts.findFirst.mock.calls[0][0].where).toEqual({ id: 46, course_id: 46n });
        expect(result).toMatchObject({ state: 'ok', course: { id: 46, title: 'Google Sheets เริ่มต้นใช้งาน', hasCertificate: true }, round: { name: 'รุ่น 1' } });
    });

    it('a round that does not belong to the course is invalid', async () => {
        prisma.cohorts.findFirst.mockResolvedValue(null);
        expect(await loadQrEnrolment(TOKEN)).toEqual({ state: 'invalid' });
    });

    it('a DB failure is an error state, not invalid', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        prisma.course.findFirst.mockRejectedValue(new Error('db down'));
        expect(await loadQrEnrolment(TOKEN)).toEqual({ state: 'error' });
        spy.mockRestore();
    });
});

describe('QrEnrollView', () => {
    const data = { state: 'ok', token: TOKEN, course: { id: 46, title: 'Google Sheets', estimatedMinutes: 45, hasCertificate: true, coverUrl: null, category: 'ทักษะสำนักงาน' }, round: { name: 'รุ่น 1', startAt: null, endAt: null } };

    const renderView = (props) => render(<ToastProvider><QrEnrollView {...props} /></ToastProvider>);

    it('L6.1 signed in: facts, and confirm POSTs the token then follows redirectTo', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { ok: true, status: 'enrolled', courseId: 46, redirectTo: '/courses/46/learn?launch=1&fromQr=1' } });
        renderView({ data, userName: 'มานะ ฝึกฝน' });
        expect(screen.getByRole('heading', { level: 1, name: 'Google Sheets' })).toBeInTheDocument();
        expect(screen.getByText('ลงทะเบียนในชื่อ มานะ ฝึกฝน')).toBeInTheDocument();
        expect(screen.getByText('ได้ใบประกาศเมื่อเรียนจบ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ยกเลิก' })).toHaveAttribute('href', '/courses/46');
        await user.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/enroll/qr', { method: 'POST', body: { token: TOKEN } });
        expect(mockPush).toHaveBeenCalledWith('/courses/46/learn?launch=1&fromQr=1');
    });

    it('an expired token switches to L6.3; other codes stay and show the backend message', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 409, error: { code: 'ROUND_FULL', message: 'รอบเรียนเต็มแล้ว' } });
        renderView({ data, userName: 'มานะ' });
        await user.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(await screen.findByText('รอบเรียนเต็มแล้ว')).toBeInTheDocument();
        expect(mockPush).not.toHaveBeenCalled();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 400, error: { code: 'INVALID_QR_TOKEN', message: 'QR หมดอายุ' } });
        await user.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(await screen.findByRole('heading', { name: 'QR นี้ใช้ไม่ได้แล้ว' })).toBeInTheDocument();
    });

    it.each([
        [{ ok: true, data: { redirectTo: '/courses/46?pendingApproval=1&fromQr=1' } }, { kind: 'go', href: '/courses/46?pendingApproval=1&fromQr=1' }],
        [{ ok: true, data: { redirectTo: 'https://evil.example/x' } }, { kind: 'go', href: '/courses/46' }],
        [{ ok: true, data: { redirectTo: '//evil.example' } }, { kind: 'go', href: '/courses/46' }],
        [{ ok: true, data: { redirectTo: '/\\evil.example' } }, { kind: 'go', href: '/courses/46' }],
        [{ ok: false, error: { code: 'ALREADY_ENROLLED', message: 'ลงทะเบียนแล้ว' } }, { kind: 'go', href: '/courses/46' }],
        [{ ok: false, error: { code: 'INVALID_QR_TOKEN' } }, { kind: 'expired' }],
        [{ ok: false, error: { code: 'REGISTRATION_CLOSED', message: 'ปิดรับสมัครแล้ว' } }, { kind: 'toast', message: 'ปิดรับสมัครแล้ว' }],
        [{ ok: false, error: { code: 'ENROLLMENT_SUSPENDED', message: 'การลงทะเบียนของคุณถูกระงับ' } }, { kind: 'toast', message: 'การลงทะเบียนของคุณถูกระงับ' }],
        [{ ok: false, error: { code: 'NETWORK_ERROR' } }, { kind: 'toast', message: 'ลงทะเบียนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }],
    ])('outcome %j', (result, expected) => {
        expect(qrOutcome(result, 46)).toEqual(expected);
    });

    it('L6.2 visitor: login and register come back to this page', () => {
        render(<QrEnrollView data={data} userName={null} />);
        expect(screen.getByRole('heading', { level: 1, name: 'เข้าสู่ระบบเพื่อลงทะเบียนเรียน' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เข้าสู่ระบบ' })).toHaveAttribute('href', returnHref('/login', TOKEN));
        expect(returnHref('/login', TOKEN)).toBe(`/login?next=${encodeURIComponent(`/enroll/qr/confirm?t=${TOKEN}`)}`);
        expect(screen.queryByRole('link', { name: 'ยืนยันลงทะเบียน' })).not.toBeInTheDocument();
    });

    it('L6.3 invalid or expired, and the error state', () => {
        const { rerender } = render(<QrEnrollView data={{ state: 'invalid' }} userName="x" />);
        expect(screen.getByRole('heading', { name: 'QR นี้ใช้ไม่ได้แล้ว' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูคอร์สทั้งหมด' })).toHaveAttribute('href', '/courses');
        rerender(<QrEnrollView data={{ state: 'error' }} userName="x" />);
        expect(screen.getByRole('alert')).toHaveTextContent('โหลดข้อมูลคอร์สไม่สำเร็จ');
    });

    it('course titles are text', () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        render(<QrEnrollView data={{ ...data, course: { ...data.course, title: evil } }} userName={evil} />);
        expect(document.querySelector('img[onerror]')).toBeNull();
    });
});

describe('course-level QR: the learner picks the round (feature map #11)', () => {
    const ROUNDS = [
        { id: 1, name: 'รุ่น 1', startAt: '2026-11-01T00:00:00Z', endAt: '2026-12-01T00:00:00Z', registrationStart: null, registrationEnd: null, maxLearners: 10, seatsTaken: 10 },
        { id: 2, name: 'รุ่น 2', startAt: '2026-12-01T00:00:00Z', endAt: '2027-01-01T00:00:00Z', registrationStart: null, registrationEnd: null, maxLearners: null },
        { id: 3, name: 'รุ่น 3', startAt: '2027-01-01T00:00:00Z', endAt: '2027-02-01T00:00:00Z', registrationStart: null, registrationEnd: null, maxLearners: null },
    ];

    it('a course token (no round, no section) lists the course page rounds with availability', async () => {
        verifySessionToken.mockResolvedValue({ kind: 'qr-enroll', courseId: 46, sectionId: null });
        loadCourse.mockResolvedValueOnce({ status: 'ok', course: { rounds: ROUNDS } });
        // Seats taken come from the enrolment facts, as on the course page.
        readEnrolmentFacts.mockResolvedValueOnce({ rounds: new Map([[1, { seatsTaken: 10 }]]) });
        const data = await loadQrEnrolment(TOKEN);
        expect(data.round).toBeNull();
        expect(data.rounds.map((r) => [r.id, r.availability])).toEqual([[1, 'full'], [2, 'open'], [3, 'open']]);
    });

    it('a round token never asks', async () => {
        const data = await loadQrEnrolment(TOKEN);
        expect(data.round).not.toBeNull();
        expect(data.rounds).toEqual([]);
        expect(loadCourse).not.toHaveBeenCalled();
    });

    const view = (rounds) => render(
        <ToastProvider>
            <QrEnrollView data={{ state: 'ok', token: TOKEN, course: { id: 46, title: 'Google Sheets', estimatedMinutes: 45, hasCertificate: false, coverUrl: null, category: null }, round: null, rounds: rounds.map((r) => ({ ...r, availability: r.id === 1 ? 'full' : 'open' })) }} userName="สมชาย" />
        </ToastProvider>,
    );

    it('nothing is assumed with several open rounds; the choice is sent as cohortId', async () => {
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { ok: true, status: 'pending', redirectTo: '/courses/46?pendingApproval=1&fromQr=1' } });
        view(ROUNDS);
        expect(screen.getByRole('radio', { name: /รุ่น 1/ })).toBeDisabled();
        expect(screen.getByText(/เต็มแล้ว/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(await screen.findByText('เลือกรอบเรียนก่อนยืนยัน')).toBeInTheDocument();
        expect(apiFetch).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('radio', { name: /รุ่น 3/ }));
        await userEvent.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/enroll/qr', { method: 'POST', body: { token: TOKEN, cohortId: 3 } }));
        expect(mockPush).toHaveBeenCalledWith('/courses/46?pendingApproval=1&fromQr=1');
    });

    it('no open round: says so and offers no confirm', () => {
        view([ROUNDS[0]]);
        expect(screen.getByText('ตอนนี้ยังไม่มีรอบที่เปิดรับสมัคร')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'ยืนยันลงทะเบียน' })).not.toBeInTheDocument();
    });

    it('409 ROUND_REQUIRED: shows the rounds the server sent, then retries with the chosen numeric cohortId', async () => {
        apiFetch
            .mockResolvedValueOnce({ ok: false, status: 409, data: { rounds: [{ id: 5, name: 'รุ่น 5', startAt: '2026-12-01T00:00:00Z', endAt: '2027-01-01T00:00:00Z', available: true }, { id: 6, name: 'รุ่น 6', startAt: null, endAt: null, available: false }] }, error: { status: 409, code: 'ROUND_REQUIRED', message: 'กรุณาเลือกรอบเรียนก่อนลงทะเบียน' } })
            .mockResolvedValueOnce({ ok: true, status: 200, data: { ok: true, status: 'enrolled', redirectTo: '/courses/46/learn?launch=1&fromQr=1' } });
        // The page loaded with no rounds, so the first confirm sends only the token.
        view([]);
        await userEvent.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(apiFetch).toHaveBeenNthCalledWith(1, '/api/enroll/qr', { method: 'POST', body: { token: TOKEN } });
        expect(await screen.findByText('กรุณาเลือกรอบเรียนก่อนลงทะเบียน')).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /รุ่น 6/ })).toBeDisabled();
        // Exactly one round is open: preselected.
        expect(screen.getByRole('radio', { name: /รุ่น 5/ })).toBeChecked();
        await userEvent.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        await waitFor(() => expect(apiFetch).toHaveBeenNthCalledWith(2, '/api/enroll/qr', { method: 'POST', body: { token: TOKEN, cohortId: 5 } }));
        expect(mockPush).toHaveBeenCalledWith('/courses/46/learn?launch=1&fromQr=1');
    });

    it('400 INVALID_ROUND shows the backend Thai message and stays on the page', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 400, data: null, error: { status: 400, code: 'INVALID_ROUND', message: 'รอบเรียนไม่ถูกต้องสำหรับหลักสูตรนี้' } });
        view(ROUNDS);
        await userEvent.click(screen.getByRole('radio', { name: /รุ่น 3/ }));
        await userEvent.click(screen.getByRole('button', { name: 'ยืนยันลงทะเบียน' }));
        expect(await screen.findByText('รอบเรียนไม่ถูกต้องสำหรับหลักสูตรนี้')).toBeInTheDocument();
        expect(mockPush).not.toHaveBeenCalled();
    });

    it('qrOutcome: ROUND_REQUIRED maps the rounds; refusals keep the backend message', () => {
        expect(roundsFromError([{ id: 1, name: 'a', startAt: null, endAt: null, available: false }])).toEqual([{ id: 1, name: 'a', startAt: null, endAt: null, availability: 'closed' }]);
        expect(qrOutcome({ ok: false, data: { rounds: [] }, error: { code: 'ROUND_REQUIRED', message: 'x' } }, 46)).toEqual({ kind: 'rounds', rounds: [], message: 'x' });
        expect(qrOutcome({ ok: false, error: { code: 'ROUND_FULL', message: 'รอบเรียนเต็มแล้ว' } }, 46)).toEqual({ kind: 'toast', message: 'รอบเรียนเต็มแล้ว' });
    });
});
