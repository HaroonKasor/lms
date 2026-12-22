/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { findActiveIndex, findMatches, normalizeSegments, splitHighlight } from './transcript';
import TranscriptPanel from './TranscriptPanel';

const segments = normalizeSegments([
    { start: 46, end: 78, text: 'ใช้ภาษากระชับ' },
    { start: 0, end: 18, text: 'ยินดีต้อนรับ สีเขียว' },
    { start: 18, end: 46, text: 'เลือกสีเขียวแล้ว สีเขียว อีกครั้ง' },
    { start: 'x', text: 'invalid start' },
    { start: 80, text: '' },
    { start: 90, text: '<img src=x onerror="window.__pwned=1">' },
]);

describe('transcript helpers', () => {
    it('normalises and sorts segments, dropping invalid rows', () => {
        expect(segments.map((row) => row.start)).toEqual([0, 18, 46, 90]);
        expect(segments[3].end).toBe(95); // missing end → +5 s on the last line
    });

    it('selects the active line by time (binary search)', () => {
        expect(findActiveIndex(segments, -1)).toBe(-1);
        expect(findActiveIndex(segments, 0)).toBe(0);
        expect(findActiveIndex(segments, 17.9)).toBe(0);
        expect(findActiveIndex(segments, 18)).toBe(1);
        expect(findActiveIndex(segments, 85)).toBe(2);
        expect(findActiveIndex(segments, 85, { strict: true })).toBe(-1);
        expect(findActiveIndex([], 5)).toBe(-1);
    });

    it('finds every occurrence in reading order', () => {
        expect(findMatches(segments, 'สีเขียว')).toEqual([
            { index: 0, offset: 13 },
            { index: 1, offset: 5 },
            { index: 1, offset: 17 },
        ]);
        expect(findMatches(segments, '   ')).toEqual([]);
    });

    it('splits text for highlighting without treating the query as a pattern', () => {
        expect(splitHighlight('a.b a.b', '.')).toEqual([
            { text: 'a', match: false, offset: 0 },
            { text: '.', match: true, offset: 1 },
            { text: 'b a', match: false, offset: 2 },
            { text: '.', match: true, offset: 5 },
            { text: 'b', match: false, offset: 6 },
        ]);
        expect(splitHighlight('Hello', 'hello')[0]).toEqual({ text: 'Hello', match: true, offset: 0 });
        expect(splitHighlight('x', '(')).toEqual([{ text: 'x', match: false, offset: 0 }]);
    });
});

describe('<TranscriptPanel>', () => {
    const base = {
        status: 'DONE',
        segments,
        activeIndex: 1,
        lockedFrom: 2,
        query: '',
        onQueryChange: jest.fn(),
        onSeek: jest.fn(),
        onLocked: jest.fn(),
    };

    it('renders transcript text as text, never as HTML', () => {
        const { container } = render(<TranscriptPanel {...base} lockedFrom={Infinity} query="onerror" />);
        expect(container.querySelector('img')).toBeNull();
        expect(window.__pwned).toBeUndefined();
        const mark = container.querySelector('mark');
        expect(mark.textContent).toBe('onerror');
        expect(mark.closest('button').textContent).toContain('<img src=x');
    });

    it('marks the playing line and seeks on click; locked lines only show the notice', async () => {
        const user = userEvent.setup();
        const onSeek = jest.fn();
        const onLocked = jest.fn();
        render(<TranscriptPanel {...base} onSeek={onSeek} onLocked={onLocked} />);
        const lines = screen.getAllByRole('button', { name: /^(ไปที่|.*ยังข้ามไปไม่ได้)/ });
        expect(lines[1]).toHaveAttribute('aria-current', 'true');
        await user.click(lines[0]);
        expect(onSeek).toHaveBeenCalledWith(0);
        expect(lines[2]).toHaveAttribute('aria-disabled', 'true');
        await user.click(lines[2]);
        expect(onLocked).toHaveBeenCalledWith(46);
        expect(onSeek).toHaveBeenCalledTimes(1);
    });

    it('shows "1 จาก 3" and steps through the results', async () => {
        const user = userEvent.setup();
        render(<TranscriptPanel {...base} query="สีเขียว" />);
        expect(screen.getByText('1 จาก 3')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ผลถัดไป' }));
        expect(screen.getByText('2 จาก 3')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ผลก่อนหน้า' }));
        await user.click(screen.getByRole('button', { name: 'ผลก่อนหน้า' }));
        expect(screen.getByText('3 จาก 3')).toBeInTheDocument();
    });

    it('says when nothing matches', () => {
        render(<TranscriptPanel {...base} query="ไม่มีคำนี้" />);
        expect(screen.getByText('ไม่พบคำนี้ในคลิปนี้')).toBeInTheDocument();
    });

    it('has a pending and an empty state', () => {
        const { rerender } = render(<TranscriptPanel {...base} status="PROCESSING" segments={[]} />);
        expect(screen.getByText('กำลังจัดทำข้อความของคลิปนี้')).toBeInTheDocument();
        rerender(<TranscriptPanel {...base} status="FAILED" segments={[]} />);
        expect(screen.getByText('คลิปนี้ยังไม่มีข้อความ')).toBeInTheDocument();
    });
});
