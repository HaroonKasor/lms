/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }), usePathname: () => '/my-notes' }));

import { ToastProvider } from '@/components/ui/Toast';
import NotesView, { SEARCH_DEBOUNCE_MS, formatPosition, groupNotes, noteHref, searchTerm } from './NotesView';

const NOTES = [
    { id: 41, courseId: 12, courseTitle: 'Excel พื้นฐาน', sectionTitle: 'คลิป 2', positionSeconds: 205, body: 'ใช้ F4 ล็อกเซลล์', createdAt: '2026-10-25T00:00:00Z', updatedAt: '2026-10-25T00:00:00Z' },
    { id: 42, courseId: 13, courseTitle: 'Google Sheets', sectionTitle: null, positionSeconds: null, body: 'แชร์แบบผู้แสดงความคิดเห็น', createdAt: '2026-10-22T00:00:00Z', updatedAt: '2026-10-22T00:00:00Z' },
    { id: 43, courseId: 12, courseTitle: 'Excel พื้นฐาน', sectionTitle: 'คลิป 4', positionSeconds: 72, body: 'SUM ใช้ช่วง A1:A10', createdAt: '2026-10-26T00:00:00Z', updatedAt: '2026-10-26T00:00:00Z' },
];
const list = (items, total = items.length) => ({ ok: true, status: 200, data: { items, total, groups: [{ courseId: 12, courseTitle: 'Excel พื้นฐาน', count: 3 }, { courseId: 13, courseTitle: 'Google Sheets', count: 1 }] } });

function setup(fetcher, mediaCourseIds = [12]) {
    return render(
        <ToastProvider>
            <NotesView fetcher={fetcher} mediaCourseIds={mediaCourseIds} />
        </ToastProvider>,
    );
}

describe('helpers', () => {
    it('positions, links, groups and search bounds', () => {
        expect(formatPosition(94)).toBe('01:34');
        expect(formatPosition(3725)).toBe('1:02:05');
        expect(noteHref(NOTES[0], new Set([12]))).toBe('/courses/12/play?t=205');
        expect(noteHref(NOTES[0], new Set())).toBe('/courses/12/learn');
        expect(noteHref({ courseId: 'x' }, new Set())).toBeNull();
        expect(groupNotes(NOTES, list(NOTES).data.groups).map((g) => [g.courseId, g.notes.length, g.count])).toEqual([[12, 2, 3], [13, 1, 1]]);
        expect(searchTerm(' a ')).toBe('');
        expect(searchTerm('สูตร')).toBe('สูตร');
        expect(searchTerm('x'.repeat(150))).toHaveLength(100);
    });
});

describe('NotesView (L5.1 / L5.3)', () => {
    it('loading, then notes grouped by course with player links', async () => {
        let resolve;
        setup(jest.fn(() => new Promise((r) => (resolve = r))));
        expect(screen.getByRole('status', { name: 'กำลังโหลดโน้ต' })).toBeInTheDocument();
        await act(async () => resolve(list(NOTES)));
        expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Excel พื้นฐาน', 'Google Sheets']);
        expect(screen.getByText('3 โน้ต')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'เปิดบทเรียนที่ 03:25 · คลิป 2' })).toHaveAttribute('href', '/courses/12/play?t=205');
    });

    it('edit: PATCH the body and show the saved text', async () => {
        const fetcher = jest.fn(async (url, init) => {
            if (init?.method === 'PATCH') return { ok: true, status: 200, data: { item: { ...NOTES[0], body: init.body.body } } };
            return list(NOTES);
        });
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: /^แก้ไขโน้ต: ใช้ F4/ }));
        const dialog = screen.getByRole('dialog', { name: 'แก้ไขโน้ต' });
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '  ใช้ F4 ทุกครั้ง  ' } });
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'บันทึกโน้ต' })));
        expect(fetcher).toHaveBeenCalledWith('/api/notes/41', { method: 'PATCH', body: { body: 'ใช้ F4 ทุกครั้ง' } });
        expect(await screen.findByText('ใช้ F4 ทุกครั้ง')).toBeInTheDocument();
        expect(screen.getByText('บันทึกโน้ตแล้ว')).toBeInTheDocument();
    });

    it('edit refuses an empty body without calling the API', async () => {
        const fetcher = jest.fn(async () => list(NOTES));
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: /^แก้ไขโน้ต: ใช้ F4/ }));
        const dialog = screen.getByRole('dialog');
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '   ' } });
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'บันทึกโน้ต' })));
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(screen.getByText('พิมพ์โน้ตก่อนบันทึก')).toBeInTheDocument();
    });

    it('delete: confirm dialog, DELETE, row gone and count drops', async () => {
        const fetcher = jest.fn(async (url, init) => (init?.method === 'DELETE' ? { ok: true, status: 204, data: null } : list(NOTES)));
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: /^ลบโน้ต: ใช้ F4/ }));
        const dialog = screen.getByRole('dialog', { name: 'ลบโน้ตนี้' });
        expect(dialog).toHaveTextContent('ลบแล้วกู้คืนไม่ได้');
        await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'ลบโน้ต' })));
        expect(fetcher).toHaveBeenCalledWith('/api/notes/41', { method: 'DELETE' });
        expect(screen.queryByText('ใช้ F4 ล็อกเซลล์')).not.toBeInTheDocument();
        expect(screen.getByText('2 โน้ต')).toBeInTheDocument();
    });

    it('a note deleted elsewhere (404) is removed with a clear message', async () => {
        const fetcher = jest.fn(async (url, init) => (init?.method === 'DELETE' ? { ok: false, status: 404, error: {} } : list(NOTES)));
        setup(fetcher);
        fireEvent.click(await screen.findByRole('button', { name: /^ลบโน้ต: ใช้ F4/ }));
        await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลบโน้ต' })));
        expect(screen.getByText('โน้ตนี้ถูกลบไปแล้ว')).toBeInTheDocument();
    });

    it('search waits for a pause, then shows the no-match state with clear', async () => {
        jest.useFakeTimers();
        try {
            const fetcher = jest.fn(async (url) => (url.includes('q=') ? list([]) : list(NOTES)));
            setup(fetcher);
            await act(async () => {});
            const box = screen.getByRole('searchbox', { name: 'ค้นหาโน้ต' });
            fireEvent.change(box, { target: { value: 'ส' } });
            fireEvent.change(box, { target: { value: 'สูตร' } });
            act(() => jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 50));
            expect(fetcher).toHaveBeenCalledTimes(1);
            await act(async () => jest.advanceTimersByTime(100));
            expect(fetcher).toHaveBeenCalledTimes(2);
            expect(fetcher.mock.calls[1][0]).toContain(`q=${encodeURIComponent('สูตร')}`);
            expect(screen.getByText('ไม่พบโน้ตที่ตรงกับ “สูตร”')).toBeInTheDocument();
            await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'ล้างการค้นหา' })[0]));
            expect(box).toHaveValue('');
        } finally {
            jest.useRealTimers();
        }
    });

    it('empty and error states', async () => {
        const fetcher = jest.fn().mockResolvedValueOnce({ ok: false, status: 500, error: {} }).mockResolvedValueOnce(list([]));
        setup(fetcher);
        fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ยังไม่มีโน้ต')).toBeInTheDocument();
    });

    it('note bodies are plain text', async () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        setup(async () => list([{ ...NOTES[0], body: evil, courseTitle: evil }]));
        expect((await screen.findAllByText(evil)).length).toBe(2);
        expect(document.querySelector('img[onerror]')).toBeNull();
    });
});
