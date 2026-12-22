/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }), usePathname: () => '/certificates' }));

import { ToastProvider } from '@/components/ui/Toast';
import CertificatesView from './CertificatesView';
import CertificateView, { toViewModel } from './CertificateView';
import { downloadCertificatePdf, filterCertificates, formatHours, shareTargets, splitCertificates, unescapeHtml } from './certUtils';

const API = [
    { status: 'issued', verifyCode: 'cert_AAA111', courseName: 'PDPA ภาคปฏิบัติ', courseId: 53, recipientName: 'มานี เรียนรู้', issuedAt: '2026-11-13T15:35:14.000Z', enrollment: { courses: { secret: 'x' } } },
    { status: 'issued', verifyCode: 'cert_BBB222', courseName: 'Excel', courseId: 50, recipientName: 'มานี', issuedAt: '2025-03-01T00:00:00.000Z' },
    { status: 'issued', verifyCode: 'cert_PATH01', learningPathId: 7, learningPath: { title: 'เส้นทางสำนักงาน', courses: [1, 2, 3] }, issuedAt: '2026-10-01T00:00:00.000Z' },
    { status: 'pending', reasonCode: 'QUESTIONNAIRE_REQUIRED', courseId: 54, courseName: 'การนำเสนอ' },
    { status: 'issued', verifyCode: 'bad code<script>', courseName: 'x' },
    { status: 'revoked', verifyCode: 'cert_REVOKED', courseName: 'y' },
];
const ok = (data) => ({ ok: true, status: 200, data });
const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

describe('certUtils', () => {
    it('splits issued, path and questionnaire-pending items and drops the rest', () => {
        const { certificates, pending } = splitCertificates(API);
        expect(certificates.map((x) => [x.code, x.kind])).toEqual([['cert_AAA111', 'course'], ['cert_BBB222', 'course'], ['cert_PATH01', 'path']]);
        expect(certificates[2]).toMatchObject({ title: 'เส้นทางสำนักงาน', courseCount: 3 });
        expect(pending).toEqual([{ courseId: 54, courseName: 'การนำเสนอ' }]);
        expect(JSON.stringify(certificates)).not.toMatch(/secret/);
    });

    it('filters by kind, Buddhist-era year and course', () => {
        const { certificates } = splitCertificates(API);
        expect(filterCertificates(certificates, { kind: 'course', year: '2569', courseId: '' }).map((x) => x.code)).toEqual(['cert_AAA111']);
        expect(filterCertificates(certificates, { kind: 'course', year: '', courseId: '50' }).map((x) => x.code)).toEqual(['cert_BBB222']);
    });

    it('formats hours, undoes entities once and builds share links from the URL only', () => {
        expect(formatHours(2.0833)).toBe('2 ชม. 05 นาที');
        expect(formatHours(0.5)).toBe('30 นาที');
        expect(formatHours(0)).toBe('');
        expect(unescapeHtml('A &amp; B &lt;b&gt;')).toBe('A & B <b>');
        const links = shareTargets('https://x.test/verify/abc?a=1&b=2', 'Excel & งาน');
        expect(links.line).toBe('https://social-plugins.line.me/lineit/share?url=https%3A%2F%2Fx.test%2Fverify%2Fabc%3Fa%3D1%26b%3D2');
        expect(links.linkedin.startsWith('https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2F')).toBe(true);
        expect(links.email.startsWith('mailto:?subject=')).toBe(true);
    });
});

describe('downloadCertificatePdf', () => {
    const res = (status, body, blob) => ({ ok: status === 200, status, json: async () => body, blob: async () => blob });

    it('saves the PDF on 200', async () => {
        const saveBlob = jest.fn();
        const result = await downloadCertificatePdf('cert_AAA111', { fetchImpl: async () => res(200, null, 'PDF'), saveBlob });
        expect(result).toEqual({ kind: 'downloaded' });
        expect(saveBlob).toHaveBeenCalledWith('PDF', 'certificate-cert_AAA111.pdf');
    });

    it('503 PDF_UNAVAILABLE opens the print view instead', async () => {
        const openWindow = jest.fn(() => ({}));
        const result = await downloadCertificatePdf('cert_AAA111', { fetchImpl: async () => res(503, { error: { code: 'PDF_UNAVAILABLE' } }), openWindow });
        expect(openWindow).toHaveBeenCalledWith('/certificates/cert_AAA111?print=1');
        expect(result.kind).toBe('fallback');
        const blocked = await downloadCertificatePdf('cert_AAA111', { fetchImpl: async () => res(503, {}), openWindow: () => null });
        expect(blocked.kind).toBe('fallback-blocked');
    });

    it('409 shows the backend Thai text; 429 and network errors have their own text; bad codes never fetch', async () => {
        expect((await downloadCertificatePdf('cert_A1', { fetchImpl: async () => res(409, { error: { code: 'QUESTIONNAIRE_REQUIRED', message: 'กรุณาตอบแบบสอบถามก่อน' } }) })).message).toBe('กรุณาตอบแบบสอบถามก่อน');
        expect((await downloadCertificatePdf('cert_A1', { fetchImpl: async () => res(409, { error: { code: 'X', message: 'Unavailable' } }) })).message).toBe('ใบประกาศนี้ยังดาวน์โหลดไม่ได้');
        expect((await downloadCertificatePdf('cert_A1', { fetchImpl: async () => res(429, {}) })).message).toMatch(/บ่อยเกินไป/);
        expect((await downloadCertificatePdf('cert_A1', { fetchImpl: async () => { throw new Error('offline'); } })).kind).toBe('error');
        const fetchImpl = jest.fn();
        expect((await downloadCertificatePdf('../x', { fetchImpl })).kind).toBe('error');
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});

describe('CertificatesView (B3.1 / B3.1b / B3.2)', () => {
    it('loading, then cards, pending questionnaire link, filters and the path tab', async () => {
        let resolve;
        const fetcher = jest.fn(() => new Promise((r) => (resolve = r)));
        wrap(<CertificatesView fetcher={fetcher} />);
        expect(screen.getByRole('status', { name: 'กำลังโหลดใบประกาศ' })).toBeInTheDocument();
        await act(async () => resolve(ok(API)));
        expect(screen.getByRole('tab', { name: /ใบประกาศคอร์ส\s*2/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('แสดง 2 ใบ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ตอบแบบสอบถามของ การนำเสนอ' })).toHaveAttribute('href', '/courses/54/questionnaire');
        expect(screen.getByRole('link', { name: 'ดูใบประกาศ PDPA ภาคปฏิบัติ' })).toHaveAttribute('href', '/certificates/cert_AAA111');
        fireEvent.click(screen.getByRole('combobox', { name: 'กรองตามปี' }));
        fireEvent.click(screen.getByRole('option', { name: '2568' }));
        expect(screen.getByText('แสดง 1 ใบ')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('tab', { name: /ใบประกาศเส้นทาง/ }));
        expect(screen.getByText('ใบประกาศเส้นทาง · 3 คอร์ส')).toBeInTheDocument();
    });

    it('empty (B3.2) and error with retry', async () => {
        const fetcher = jest.fn().mockResolvedValueOnce({ ok: false, status: 500, error: { message: 'x' } }).mockResolvedValueOnce(ok([]));
        wrap(<CertificatesView fetcher={fetcher} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('โหลดใบประกาศไม่สำเร็จ');
        fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ยังไม่มีใบประกาศ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'ไปเรียนต่อ' })).toHaveAttribute('href', '/my-courses');
    });

    it('copy link puts the public verify URL on the clipboard and says so', async () => {
        const writeText = jest.fn(async () => {});
        Object.assign(navigator, { clipboard: { writeText } });
        wrap(<CertificatesView fetcher={async () => ok([API[0]])} />);
        fireEvent.click(await screen.findByRole('button', { name: 'คัดลอกลิงก์ตรวจสอบ' }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/verify/cert_AAA111`));
        expect(await screen.findByText('คัดลอกลิงก์ตรวจสอบแล้ว')).toBeInTheDocument();
    });

    it('the share menu offers copy, LINE, e-mail and LinkedIn', async () => {
        wrap(<CertificatesView fetcher={async () => ok([API[0]])} />);
        fireEvent.click(await screen.findByRole('button', { name: /แชร์/ }));
        expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['คัดลอกลิงก์ตรวจสอบ', 'ส่งทาง LINE', 'ส่งทางอีเมล', 'โพสต์บน LinkedIn']);
    });

    it('titles and names render as text', async () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        wrap(<CertificatesView fetcher={async () => ok([{ ...API[0], courseName: evil, recipientName: evil }])} />);
        expect((await screen.findAllByText(evil)).length).toBeGreaterThan(0);
        expect(document.querySelector('img[onerror]')).toBeNull();
    });
});

describe('CertificateView (B5.5)', () => {
    const data = { recipient: 'มานี &amp; ทีม', course: 'PDPA &lt;ภาคปฏิบัติ&gt;', issuedAt: '2026-11-13T00:00:00.000Z', hours: 1.1667, verifyUrl: 'javascript:alert(1)', code: 'cert_AAA111' };

    it('maps render data: entities undone once, unsafe verify URL replaced', () => {
        const view = toViewModel(data, 'cert_AAA111', 'https://lms.test');
        expect(view).toMatchObject({ recipient: 'มานี & ทีม', course: 'PDPA <ภาคปฏิบัติ>', hours: '1 ชม. 10 นาที', verifyUrl: 'https://lms.test/verify/cert_AAA111' });
    });

    it('shows the certificate and prints when opened as the PDF fallback', async () => {
        jest.useFakeTimers();
        const print = jest.spyOn(window, 'print').mockImplementation(() => {});
        wrap(<CertificateView code="cert_AAA111" print fetcher={async () => ok(data)} />);
        await act(async () => {});
        expect(screen.getAllByText('มานี & ทีม').length).toBeGreaterThan(0);
        expect(screen.getByRole('img', { name: 'คิวอาร์โค้ดสำหรับตรวจสอบใบประกาศ' })).toBeInTheDocument();
        // issue → view → download → verify: the verify step is a visible link to the public check.
        expect(screen.getByRole('link', { name: 'เปิดหน้าตรวจสอบใบประกาศ' })).toHaveAttribute('href', '/verify/cert_AAA111');
        act(() => jest.advanceTimersByTime(400));
        expect(print).toHaveBeenCalled();
        print.mockRestore();
        jest.useRealTimers();
    });

    it.each([
        [403, 'ใบประกาศนี้เป็นของผู้เรียนคนอื่น เปิดดูได้เฉพาะเจ้าของ'],
        [404, 'ไม่พบใบประกาศนี้'],
        [409, 'ใบประกาศนี้ยังไม่พร้อมให้ดู'],
    ])('%i has its own state', async (status, text) => {
        wrap(<CertificateView code="cert_AAA111" fetcher={async () => ({ ok: false, status, error: { message: 'x' } })} />);
        expect(await screen.findByText(text)).toBeInTheDocument();
    });

    it('error with retry', async () => {
        const fetcher = jest.fn().mockResolvedValueOnce({ ok: false, status: 500, error: {} }).mockResolvedValueOnce(ok(data));
        wrap(<CertificateView code="cert_AAA111" fetcher={fetcher} />);
        fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'ลองใหม่' }));
        expect((await screen.findAllByText('มานี & ทีม')).length).toBeGreaterThan(0);
    });
});
