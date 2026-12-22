/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AiFinder, { searchHref } from './AiFinder';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
const { apiFetch } = jest.requireMock('@/lib/client/apiFetch');

const course = { id: 52, title: 'Excel สรุปรายงาน', coverUrl: null, estimatedMinutes: 60, free: true };

function deferred() {
    let resolve;
    const promise = new Promise((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

function setup() {
    const user = userEvent.setup();
    render(<AiFinder title={<h1>title</h1>} preview={<div>preview card</div>} />);
    return { user, box: screen.getByRole('textbox', { name: 'ถาม AI หรือค้นหาคอร์ส' }) };
}

beforeEach(() => {
    apiFetch.mockReset();
    // Instant catalogue results (H1) answer with nothing unless a test says otherwise.
    apiFetch.mockImplementation(async (path) => (path.startsWith('/api/catalog/') ? { ok: true, status: 200, data: { items: [], total: 0 } } : { ok: false, status: 500, error: { status: 500, code: 'INTERNAL_ERROR' } }));
});

describe('AiFinder', () => {
    it('shows chips, the start button and the preview while idle', () => {
        setup();
        expect(screen.getByText('preview card')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'เริ่ม Excel จากศูนย์' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เริ่มเรียนฟรี' })).toHaveAttribute('href', '/register');
    });

    it('idle → thinking → result on Enter, with course links and a polite announcement', async () => {
        const answer = deferred();
        apiFetch.mockImplementation((path) => (path === '/api/course-finder' ? answer.promise : Promise.resolve({ ok: true, data: { items: [], total: 0 } })));
        const { user, box } = setup();
        await user.type(box, 'อยากทำรายงานด้วย Excel ให้เป็น{Enter}');

        expect(apiFetch).toHaveBeenCalledWith('/api/course-finder', expect.objectContaining({ method: 'POST', body: { message: 'อยากทำรายงานด้วย Excel ให้เป็น' } }));
        expect(screen.getAllByText('กำลังหาคอร์สที่เหมาะกับเป้าหมายของคุณ').length).toBeGreaterThan(0);
        expect(screen.queryByText('preview card')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ส่งคำถาม' })).toBeDisabled();

        await act(async () => answer.resolve({ ok: true, status: 200, data: { reply: 'แนะนำ Excel สรุปรายงาน', courses: [course], paths: [{ id: 1, title: 'เส้นทางสำนักงาน', level: 'beginner' }], refused: false, fallback: false } }));

        expect(screen.getByText('แนะนำ Excel สรุปรายงาน')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Excel สรุปรายงาน/ })).toHaveAttribute('href', '/courses/52');
        expect(screen.getByRole('link', { name: /เส้นทางสำนักงาน/ })).toHaveAttribute('href', '/paths/1');
        expect(screen.getByRole('link', { name: 'เริ่มเส้นทางนี้' })).toHaveAttribute('href', '/paths/1');
        expect(screen.getByRole('status')).toHaveTextContent('แนะนำ 2 รายการ');
    });

    it('renders the model reply as text, never as HTML', async () => {
        const payload = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><b>bold</b>';
        apiFetch.mockImplementation(async (path) => (path === '/api/course-finder'
            ? { ok: true, status: 200, data: { reply: payload, courses: [], paths: [], refused: false, fallback: false } }
            : { ok: true, data: { items: [], total: 0 } }));
        const { user, box } = setup();
        await user.type(box, 'อะไรก็ได้ที่เป็นประโยคยาว ๆ หน่อย{Enter}');

        expect(await screen.findByText(payload)).toBeInTheDocument();
        expect(document.querySelector('img[src="x"]')).toBeNull();
        expect(document.querySelector('b')).toBeNull();
        expect(document.querySelectorAll('script')).toHaveLength(0);
        expect(window.__pwned).toBeUndefined();
    });

    it('error (fallback payload) → retry asks again with the same message', async () => {
        apiFetch.mockImplementation(async (path) => (path === '/api/course-finder'
            ? { ok: true, status: 200, data: { reply: 'ขออภัย', courses: [], paths: [], refused: false, fallback: true } }
            : { ok: true, data: { items: [], total: 0 } }));
        const { user, box } = setup();
        await user.type(box, 'ทดสอบ #error ข้อความยาว{Enter}');

        expect(await screen.findByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('ตอบคำถามไม่สำเร็จ ลองใหม่อีกครั้ง หรือค้นหาแบบปกติ');
        expect(screen.getAllByText('ตอบคำถามไม่สำเร็จ ลองใหม่อีกครั้ง หรือค้นหาแบบปกติ')).toHaveLength(2); // panel + live region
        expect(screen.getByRole('link', { name: 'ค้นหาแบบปกติ' })).toHaveAttribute('href', `/courses?q=${encodeURIComponent('ทดสอบ #error ข้อความยาว')}`);

        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        const asks = apiFetch.mock.calls.filter(([path]) => path === '/api/course-finder');
        expect(asks).toHaveLength(2);
        expect(asks[1][1].body).toEqual({ message: 'ทดสอบ #error ข้อความยาว' });
    });

    it('429 shows the wait from Retry-After and no retry button', async () => {
        apiFetch.mockImplementation(async (path) => (path === '/api/course-finder'
            ? { ok: false, status: 429, data: null, error: { status: 429, code: 'RATE_LIMITED', message: 'x', retryAfter: 120 } }
            : { ok: true, data: { items: [], total: 0 } }));
        const { user, box } = setup();
        await user.type(box, 'ขอคอร์สสำหรับหัวหน้างานใหม่หน่อย{Enter}');

        expect(await screen.findAllByText('ถามผู้ช่วย AI บ่อยเกินไป ถามได้อีกครั้งในอีก 2 นาที หรือค้นหาแบบปกติ')).toHaveLength(2);
        expect(screen.queryByRole('button', { name: 'ลองใหม่' })).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('2 นาที');
    });

    it('a chip fills the box and asks at once', async () => {
        apiFetch.mockImplementation(async (path) => (path === '/api/course-finder'
            ? { ok: true, status: 200, data: { reply: 'ok', courses: [course], paths: [], refused: false, fallback: false } }
            : { ok: true, data: { items: [], total: 0 } }));
        const { user, box } = setup();
        await user.click(screen.getByRole('button', { name: 'อยากได้ใบประกาศ PDPA' }));
        expect(box).toHaveValue('อยากได้ใบประกาศ PDPA');
        expect(apiFetch).toHaveBeenCalledWith('/api/course-finder', expect.objectContaining({ body: { message: 'อยากได้ใบประกาศ PDPA' } }));
        expect(await screen.findByText('ok')).toBeInTheDocument();
    });

    it('Shift+Enter adds a line and does not ask; typing never calls the AI', async () => {
        const { user, box } = setup();
        await user.type(box, 'บรรทัดแรก{Shift>}{Enter}{/Shift}บรรทัดสอง');
        expect(box).toHaveValue('บรรทัดแรก\nบรรทัดสอง');
        expect(apiFetch.mock.calls.filter(([path]) => path === '/api/course-finder')).toHaveLength(0);
    });

    it('keywords show debounced instant catalogue results (H1)', async () => {
        apiFetch.mockImplementation(async (path) => (path.startsWith('/api/catalog/courses')
            ? { ok: true, status: 200, data: { items: [course], total: 2 } }
            : { ok: false, status: 500, error: {} }));
        const { user, box } = setup();
        await user.type(box, 'Excel');
        expect(await screen.findByRole('link', { name: 'ดูผลค้นหาทั้งหมด (2)' }, { timeout: 2000 })).toHaveAttribute('href', '/courses?q=Excel');
        expect(screen.getByRole('link', { name: /Excel สรุปรายงาน/ })).toHaveAttribute('href', '/courses/52');
        // Debounced: one catalogue request for the final word, not one per key.
        const searches = apiFetch.mock.calls.filter(([path]) => path.startsWith('/api/catalog/courses'));
        expect(searches).toHaveLength(1);
        expect(searches[0][0]).toBe('/api/catalog/courses?q=Excel&pageSize=3');
    });

    it('caps the box at 500 characters', () => {
        setup();
        expect(screen.getByRole('textbox')).toHaveAttribute('maxLength', '500');
    });

    it('builds search links only for catalogue-sized queries', () => {
        expect(searchHref('Excel')).toBe('/courses?q=Excel');
        expect(searchHref('x'.repeat(101))).toBe('/courses');
        expect(searchHref('  ')).toBe('/courses');
    });
});
