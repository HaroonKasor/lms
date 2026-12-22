/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import CompletionView from './CompletionView';
import { formatWatched, nextSteps, pickCertificate } from './completion';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));

const issued = { status: 'issued', verifyCode: 'cert_AbC123' };
const held = { status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED' };
const q = (status, requiredForCertificate = false) => ({ status, requiredForCertificate });

describe('nextSteps — every certificate / questionnaire state', () => {
    it.each([
        // [case, input, certificate state, primary, optional questionnaire link, all-certificates link]
        ['issued, no questionnaire', { hasCertificate: true, certificate: issued, questionnaire: q('NOT_REQUIRED') }, 'issued', { kind: 'certificate', href: '/certificates/cert_AbC123' }, null, true],
        ['issued, optional questionnaire open', { hasCertificate: true, certificate: issued, questionnaire: q('AVAILABLE') }, 'issued', { kind: 'certificate', href: '/certificates/cert_AbC123' }, '/courses/54/questionnaire', true],
        ['issued, questionnaire answered', { hasCertificate: true, certificate: issued, questionnaire: q('ALREADY_ANSWERED', true) }, 'issued', { kind: 'certificate', href: '/certificates/cert_AbC123' }, null, true],
        ['held for the questionnaire', { hasCertificate: true, certificate: held, questionnaire: q('AVAILABLE', true) }, 'needsQuestionnaire', { kind: 'questionnaire', href: '/courses/54/questionnaire' }, null, true],
        ['held, questionnaire lookup failed', { hasCertificate: true, certificate: held, questionnaire: null }, 'needsQuestionnaire', { kind: 'questionnaire', href: '/courses/54/questionnaire' }, null, true],
        ['not issued yet, required questionnaire open', { hasCertificate: true, certificate: null, questionnaire: q('AVAILABLE', true) }, 'needsQuestionnaire', { kind: 'questionnaire', href: '/courses/54/questionnaire' }, null, true],
        ['not issued yet, nothing gating it', { hasCertificate: true, certificate: null, questionnaire: q('NOT_REQUIRED') }, 'notYet', null, null, true],
        ['no certificate, optional questionnaire', { hasCertificate: false, certificate: null, questionnaire: q('AVAILABLE') }, 'none', null, '/courses/54/questionnaire', false],
        ['no certificate, required flag but no certificate configured', { hasCertificate: false, certificate: null, questionnaire: q('AVAILABLE', true) }, 'none', null, '/courses/54/questionnaire', false],
        ['no certificate, nothing else', { hasCertificate: false, certificate: null, questionnaire: null }, 'none', null, null, false],
        ['issued but a bad code', { hasCertificate: true, certificate: { status: 'issued', verifyCode: '../x' }, questionnaire: null }, 'notYet', null, null, true],
    ])('%s', (_name, input, state, primary, questionnaireHref, all) => {
        const out = nextSteps({ courseId: 54, ...input });
        expect(out.certificate).toBe(state);
        expect(out.primary).toEqual(primary);
        expect(out.questionnaireHref).toBe(questionnaireHref);
        expect(out.showAllCertificates).toBe(all);
    });

    it('picks this course\'s row, issued before held, never a path certificate', () => {
        const list = [
            { kind: 'path', courseId: 54, status: 'issued', verifyCode: 'p' },
            { id: null, courseId: 54, status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED' },
            { kind: 'course', courseId: 54, status: 'issued', verifyCode: 'c' },
            { kind: 'course', courseId: 7, status: 'issued', verifyCode: 'other' },
        ];
        expect(pickCertificate(list, 54).verifyCode).toBe('c');
        expect(pickCertificate(list.slice(0, 2), 54).status).toBe('pending');
        expect(pickCertificate(null, 54)).toBeNull();
    });

    it('formats watched time', () => {
        expect(formatWatched(7500)).toBe('2 ชม. 05 นาที');
        expect(formatWatched(2700)).toBe('45 นาที');
        expect(formatWatched(20)).toBe('1 นาที');
        expect(formatWatched(0)).toBe('0 นาที');
    });
});

const data = (overrides = {}) => ({
    status: 'ok',
    course: { id: 54, title: 'การนำเสนออย่างมั่นใจ', hasCertificate: true, isMedia: true },
    completedAt: '2026-10-27T05:00:00.000Z',
    clips: { done: 12, total: 12, watchedSeconds: 7500 },
    certificate: issued,
    questionnaire: q('NOT_REQUIRED'),
    myReview: null,
    related: [],
    ...overrides,
});

const renderView = (d) => render(<ToastProvider><CompletionView data={d} /></ToastProvider>);

describe('<CompletionView> (B5.1)', () => {
    beforeEach(() => {
        apiFetch.mockReset();
        mockPush.mockReset();
    });

    it('shows the finished course with real numbers and the certificate link', () => {
        renderView(data());
        expect(screen.getByRole('heading', { level: 1, name: 'การนำเสนออย่างมั่นใจ' })).toBeInTheDocument();
        expect(screen.getByText('เรียนจบแล้ว')).toBeInTheDocument();
        expect(screen.getByText('12 / 12')).toBeInTheDocument();
        expect(screen.getByText('2 ชม. 05 นาที')).toBeInTheDocument();
        expect(screen.getByText('27 ต.ค. 2569')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ดูใบประกาศ' })).toHaveAttribute('href', '/certificates/cert_AbC123');
        expect(screen.getByRole('link', { name: 'ทบทวนคลิป' })).toHaveAttribute('href', '/courses/54/play');
        expect(screen.getByRole('link', { name: 'ใบประกาศทั้งหมดของฉัน' })).toHaveAttribute('href', '/certificates');
    });

    it('a held certificate sends the learner to the questionnaire', () => {
        renderView(data({ certificate: held, questionnaire: q('AVAILABLE', true) }));
        expect(screen.queryByRole('link', { name: 'ดูใบประกาศ' })).toBeNull();
        expect(screen.getByRole('link', { name: 'ทำแบบประเมินเพื่อรับใบประกาศ' })).toHaveAttribute('href', '/courses/54/questionnaire');
    });

    it('hides tiles it has no data for (no invented numbers)', () => {
        renderView(data({ course: { id: 46, title: 'คอร์สแบบบท', hasCertificate: false, isMedia: false }, clips: null, completedAt: null, certificate: null }));
        expect(screen.queryByText('คลิปที่ดูครบ')).toBeNull();
        expect(screen.queryByText('เวลาที่ใช้')).toBeNull();
        expect(screen.queryByText('วันที่เรียนจบ')).toBeNull();
        expect(screen.getByRole('link', { name: 'ทบทวนคลิป' })).toHaveAttribute('href', '/courses/46/learn');
        expect(screen.queryByRole('link', { name: 'ใบประกาศทั้งหมดของฉัน' })).toBeNull();
    });

    it('a star saves a rating (POST), and changes it later (PATCH)', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: true, status: 201, data: { id: 77, rating: 4 } });
        renderView(data());
        await user.click(screen.getByRole('radio', { name: /4/ }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/course-reviews', { method: 'POST', body: { courseId: 54, rating: 4, comment: '' } });
        expect(await screen.findByText('ให้คะแนนแล้ว')).toBeInTheDocument();
        apiFetch.mockResolvedValueOnce({ ok: true, status: 200, data: { updatedAt: 'x' } });
        await user.click(screen.getByRole('radio', { name: /5/ }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/course-reviews/77', { method: 'PATCH', body: { rating: 5 } });
    });

    it('a failed rating is rolled back and the backend message shown', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 409, data: null, error: { status: 409, code: 'ALREADY_REVIEWED', message: 'คุณรีวิวคอร์สนี้แล้ว' } });
        renderView(data());
        await user.click(screen.getByRole('radio', { name: /3/ }));
        expect(await screen.findByText('คุณรีวิวคอร์สนี้แล้ว')).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /3/ })).not.toBeChecked();
    });
});
