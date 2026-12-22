/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import NotesPanel from './NotesPanel';
import useNotes from './useNotes';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const note = (id, body, positionSeconds = 94) => ({
    id,
    courseId: 54,
    courseTitle: 'การนำเสนออย่างมั่นใจ',
    sectionId: null,
    sectionTitle: null,
    positionSeconds,
    body,
    createdAt: '2026-11-13T10:15:00.000Z',
    updatedAt: '2026-11-13T10:20:00.000Z',
});

function Harness({ getTime = () => 61.8, onSeekNote = jest.fn() }) {
    const notes = useNotes(54);
    return <NotesPanel courseId={54} mediaItemId={6} notes={notes} getTime={getTime} onSeekNote={onSeekNote} />;
}

const renderPanel = (props) => render(<ToastProvider><Harness {...props} /></ToastProvider>);

const listOk = (items) => ({ ok: true, status: 200, data: { items, page: 1, pageSize: 50, total: items.length } });

beforeEach(() => apiFetch.mockReset());

describe('<NotesPanel>', () => {
    it('loads this course\'s notes and renders bodies as plain text', async () => {
        apiFetch.mockResolvedValueOnce(listOk([note(1, '<b>ตัวหนา</b>\nบรรทัดสอง')]));
        const { container } = renderPanel();
        expect(screen.getByText('กำลังโหลดโน้ต')).toBeInTheDocument();
        expect(await screen.findByText(/<b>ตัวหนา<\/b>/)).toBeInTheDocument();
        expect(container.querySelector('b')).toBeNull();
        expect(apiFetch).toHaveBeenCalledWith('/api/notes?courseId=54&page=1&pageSize=50', expect.anything());
    });

    it('shows the empty state', async () => {
        apiFetch.mockResolvedValueOnce(listOk([]));
        renderPanel();
        expect(await screen.findByText('ยังไม่มีโน้ตในคอร์สนี้')).toBeInTheDocument();
    });

    it('shows a red error box with retry, and retry reloads', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce({ ok: false, status: 500, data: null, error: { status: 500, code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง ลองใหม่อีกครั้ง' } });
        renderPanel();
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('โหลดโน้ตไม่สำเร็จ')).toBeInTheDocument();
        apiFetch.mockResolvedValueOnce(listOk([note(1, 'กลับมาแล้ว')]));
        await user.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('กลับมาแล้ว')).toBeInTheDocument();
    });

    it('adds a note pinned to the current second (positionSeconds = floor(current time))', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce(listOk([]));
        renderPanel({ getTime: () => 61.8 });
        await screen.findByText('ยังไม่มีโน้ตในคอร์สนี้');
        const field = screen.getByLabelText('โน้ต');
        await user.click(field);
        expect(screen.getByText('ที่ 01:01')).toBeInTheDocument();
        await user.type(field, '  สรุปประเด็นสำคัญ  ');
        apiFetch.mockResolvedValueOnce({ ok: true, status: 201, data: { item: note(9, 'สรุปประเด็นสำคัญ', 61) } });
        await user.click(screen.getByRole('button', { name: 'จดโน้ต' }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/notes', {
            method: 'POST',
            body: { courseId: 54, mediaItemId: 6, positionSeconds: 61, body: 'สรุปประเด็นสำคัญ' },
        });
        expect(await screen.findByText('สรุปประเด็นสำคัญ')).toBeInTheDocument();
        expect(screen.getByText('จดโน้ตแล้ว')).toBeInTheDocument();
        expect(field).toHaveValue('');
    });

    it('shows the backend message when saving fails and keeps the draft', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce(listOk([]));
        renderPanel();
        await screen.findByText('ยังไม่มีโน้ตในคอร์สนี้');
        await user.type(screen.getByLabelText('โน้ต'), 'ร่าง');
        apiFetch.mockResolvedValueOnce({ ok: false, status: 429, data: null, error: { status: 429, code: 'RATE_LIMITED', message: 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง' } });
        await user.click(screen.getByRole('button', { name: 'จดโน้ต' }));
        expect(await screen.findByText('ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง')).toBeInTheDocument();
        expect(screen.getByLabelText('โน้ต')).toHaveValue('ร่าง');
    });

    it('seeks when a note\'s time is clicked', async () => {
        const user = userEvent.setup();
        const onSeekNote = jest.fn();
        apiFetch.mockResolvedValueOnce(listOk([note(1, 'ที่นาทีครึ่ง', 90)]));
        renderPanel({ onSeekNote });
        await user.click(await screen.findByRole('button', { name: 'ไปที่ 01:30' }));
        expect(onSeekNote).toHaveBeenCalledWith(expect.objectContaining({ id: 1, positionSeconds: 90 }));
    });

    it('edits an own note with PATCH', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce(listOk([note(1, 'เดิม')]));
        renderPanel();
        await screen.findByText('เดิม');
        await user.click(screen.getByRole('button', { name: 'ตัวเลือกของโน้ต' }));
        await user.click(screen.getByRole('menuitem', { name: 'แก้ไข' }));
        const field = screen.getByLabelText('แก้ไข');
        await user.clear(field);
        await user.type(field, 'ใหม่');
        apiFetch.mockResolvedValueOnce({ ok: true, status: 200, data: { item: { ...note(1, 'ใหม่'), updatedAt: '2026-11-13T11:00:00.000Z' } } });
        await user.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/notes/1', { method: 'PATCH', body: { body: 'ใหม่' } });
        expect(await screen.findByText('ใหม่')).toBeInTheDocument();
        expect(screen.queryByText('เดิม')).toBeNull();
    });

    it('deletes after a ConfirmDialog, with DELETE', async () => {
        const user = userEvent.setup();
        apiFetch.mockResolvedValueOnce(listOk([note(1, 'จะลบ'), note(2, 'เก็บไว้')]));
        renderPanel();
        await screen.findByText('จะลบ');
        await user.click(screen.getAllByRole('button', { name: 'ตัวเลือกของโน้ต' })[0]);
        await user.click(screen.getByRole('menuitem', { name: 'ลบ' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('ลบโน้ตนี้')).toBeInTheDocument();
        expect(within(dialog).getByText('ลบแล้วกู้คืนไม่ได้')).toBeInTheDocument();
        // cancel first: nothing is sent
        await user.click(within(dialog).getByRole('button', { name: 'ยกเลิก' }));
        expect(apiFetch).toHaveBeenCalledTimes(1);
        await user.click(screen.getAllByRole('button', { name: 'ตัวเลือกของโน้ต' })[0]);
        await user.click(screen.getByRole('menuitem', { name: 'ลบ' }));
        apiFetch.mockResolvedValueOnce({ ok: true, status: 204, data: null });
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'ลบโน้ต' }));
        expect(apiFetch).toHaveBeenLastCalledWith('/api/notes/1', { method: 'DELETE' });
        await waitFor(() => expect(screen.queryByText('จะลบ')).toBeNull());
        expect(screen.getByText('เก็บไว้')).toBeInTheDocument();
        expect(screen.getByText('ลบโน้ตแล้ว')).toBeInTheDocument();
    });
});
