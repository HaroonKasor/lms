/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ResultsView, { buildResults, statusOf } from './ResultsView';

// GET /api/me/results (docs/specs/phase2-learner.md)
const BODY = {
    courses: [
        { enrollmentId: 61, courseId: 54, title: 'การนำเสนอ', isMedia: true, status: 'COMPLETED', progressPercent: 100, scorePercent: null, passed: null, studyMinutes: 240, studyMinutesSource: 'media_playback', completedAt: '2026-11-12T00:00:00Z' },
        { enrollmentId: 62, courseId: 50, title: 'Excel', isMedia: false, status: 'LEARNING', progressPercent: 55.4, scorePercent: 88, passed: true, studyMinutes: 65, studyMinutesSource: 'lesson_position', completedAt: null },
        { enrollmentId: 63, courseId: 52, title: 'Sheets', isMedia: false, status: 'SUSPENDED', progressPercent: 10, scorePercent: null, studyMinutes: null, completedAt: null },
    ],
    totals: { courses: 3, completed: 1, inProgress: 1, studyMinutes: 305, studyMinutesComplete: false },
};
const ok = (data) => ({ ok: true, status: 200, data });

describe('buildResults', () => {
    it('uses the API numbers as they are: totals, scores, time', () => {
        const built = buildResults(BODY);
        expect(built).toMatchObject({ totalMinutes: 305, minutesComplete: false, completed: 1, learning: 1 });
        expect(built.rows.map((row) => [row.key, row.progress, row.score, row.minutes])).toEqual([[61, 100, null, 240], [62, 55, 88, 65], [63, 10, null, null]]);
    });

    it('statuses, including SUSPENDED / REJECTED / CANCELLED', () => {
        expect(statusOf('completed').tone).toBe('success');
        expect(statusOf('PENDING').label).toBe('รออนุมัติ');
        expect(statusOf('SUSPENDED')).toEqual({ tone: 'danger', label: 'ถูกระงับ' });
        expect(statusOf('REJECTED').label).toBe('ไม่ได้รับอนุมัติ');
        expect(statusOf('CANCELLED').label).toBe('ยกเลิกแล้ว');
        expect(statusOf('weird').label).toBe('ยังไม่เริ่ม');
    });

    it('an empty or odd body is an empty list, not a crash', () => {
        expect(buildResults(null)).toMatchObject({ rows: [], totalMinutes: 0 });
        expect(buildResults({ courses: [{ courseId: 'x' }] }).rows).toEqual([]);
    });
});

describe('ResultsView (L5.2)', () => {
    it('one call; totals, table rows and the total study time', async () => {
        const fetcher = jest.fn(async () => ok(BODY));
        render(<ResultsView fetcher={fetcher} />);
        expect(screen.getByRole('status', { name: 'กำลังโหลดผลการเรียน' })).toBeInTheDocument();
        await act(async () => {});
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher).toHaveBeenCalledWith('/api/me/results');
        expect(screen.getAllByText('5 ชม. 5 น.').length).toBeGreaterThan(0);
        const table = screen.getByRole('table', { name: 'ผลการเรียนรายคอร์ส' });
        expect(within(table).getByRole('rowheader', { name: 'Excel' })).toBeInTheDocument();
        expect(within(table).getByText('88%')).toBeInTheDocument();
        expect(within(table).getByText('ถูกระงับ')).toBeInTheDocument();
    });

    it('a course whose time cannot be measured shows a dash, not zero', async () => {
        render(<ResultsView fetcher={jest.fn(async () => ok(BODY))} />);
        await act(async () => {});
        const sheets = within(screen.getByRole('table')).getByRole('rowheader', { name: 'Sheets' }).closest('tr');
        expect(within(sheets).getAllByText('–').length).toBe(3);
    });

    it('error with retry, then empty', async () => {
        const fetcher = jest.fn()
            .mockResolvedValueOnce({ ok: false, status: 500, error: { message: 'ระบบขัดข้อง' } })
            .mockResolvedValueOnce(ok({ courses: [], totals: { courses: 0 } }));
        render(<ResultsView fetcher={fetcher} />);
        await act(async () => {});
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('ระบบขัดข้อง');
        fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ยังไม่มีผลการเรียน')).toBeInTheDocument();
    });

    it('course names are text', async () => {
        const evil = '<img src=x onerror="window.__pwned=1">';
        render(<ResultsView fetcher={jest.fn(async () => ok({ courses: [{ ...BODY.courses[0], title: evil }], totals: {} }))} />);
        await act(async () => {});
        expect(screen.getAllByText(evil).length).toBeGreaterThan(0);
        expect(document.querySelector('img[onerror]')).toBeNull();
    });
});
