/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import PlayerView from './PlayerView';
import PlayerBlocked from './PlayerBlocked';
import useCountdown from './useCountdown';
import { renderHook } from '@testing-library/react';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, refresh: jest.fn() }) }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn(), normaliseError: jest.fn(() => ({ code: 'X', message: '' })) }));

// The real media elements need a browser; this fake exposes the same handle
// and lets the test fire the media events.
const mockMedia = { play: jest.fn(), pause: jest.fn(), seek: jest.fn(), cue: jest.fn(), setMuted: jest.fn(), getTime: jest.fn(() => 0) };
let mockEvents = null;
function mockFakeMedia() {
    const { forwardRef, useEffect, useImperativeHandle } = jest.requireActual('react');
    return forwardRef(function FakeMedia(props, ref) {
        useImperativeHandle(ref, () => mockMedia);
        mockEvents = props;
        useEffect(() => {
            props.onReady({ duration: 240 });
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);
        return <div data-testid="media" data-start={props.start} />;
    });
}
jest.mock('./Html5Media', () => mockFakeMedia());
jest.mock('./YouTubeMedia', () => mockFakeMedia());

const clip = (key, overrides = {}) => ({
    key,
    mediaItemId: key + 10,
    title: `คลิปที่ ${key}`,
    type: 'MP4',
    youtubeId: null,
    durationSec: 240,
    maxPositionSec: 0,
    completed: false,
    transcript: { status: 'DONE', segments: [{ start: 0, end: 30, text: 'บรรทัดแรก' }] },
    ...overrides,
});

const course = { id: 54, title: 'การนำเสนออย่างมั่นใจ', mediaCourseId: 6 };

function renderPlayer({ items, noSkip = true, resumeKey = items[0].key, ...props }) {
    return render(
        <ToastProvider>
            <PlayerView course={course} player={{ noSkip, items, resume: { key: resumeKey, positionSec: 0 } }} {...props} />
        </ToastProvider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    mockEvents = null;
    apiFetch.mockResolvedValue({ ok: true, status: 200, data: {} });
});

afterEach(() => {
    jest.useRealTimers();
});

describe('resume prompt (B3.1)', () => {
    it('offers "ดูต่อจาก 01:40" and resumes there', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1, { maxPositionSec: 100 })] });
        const dialog = screen.getByRole('dialog', { name: 'เคยดูคลิปนี้ถึง 01:40' });
        await user.click(within(dialog).getByRole('button', { name: 'ดูต่อจาก 01:40' }));
        expect(mockMedia.seek).toHaveBeenCalledWith(100);
        expect(mockMedia.play).toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('"เริ่มใหม่" starts from 0', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1, { maxPositionSec: 100 })] });
        await user.click(screen.getByRole('button', { name: 'เริ่มใหม่' }));
        expect(mockMedia.seek).toHaveBeenCalledWith(0);
        expect(mockMedia.play).toHaveBeenCalled();
    });

    it('no prompt for a finished clip', () => {
        renderPlayer({ items: [clip(1, { maxPositionSec: 240, completed: true })] });
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('no-skip (B3.2)', () => {
    it('blocks a seek past the furthest point, shows the notice, and allows seeking back', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1, { maxPositionSec: 100 })] });
        await user.click(screen.getByRole('button', { name: 'เริ่มใหม่' }));
        const slider = screen.getByRole('slider', { name: 'ตำแหน่งวิดีโอ' });
        slider.focus();
        await user.keyboard('{End}');
        expect(mockMedia.seek).toHaveBeenLastCalledWith(100);
        expect(screen.getAllByText('ยังข้ามไปช่วงนี้ไม่ได้').length).toBeGreaterThan(0);
        await user.keyboard('{Home}');
        expect(mockMedia.seek).toHaveBeenLastCalledWith(0);
    });

    it('a free course seeks anywhere', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1)], noSkip: false });
        screen.getByRole('slider').focus();
        await user.keyboard('{End}');
        expect(mockMedia.seek).toHaveBeenLastCalledWith(240);
        expect(screen.queryByText('ยังข้ามไปช่วงนี้ไม่ได้')).toBeNull();
    });

    it('a ?t= deep link past the furthest point is clamped to it', () => {
        renderPlayer({ items: [clip(1, { maxPositionSec: 100 })], startAt: 200 });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(mockMedia.cue).toHaveBeenCalledWith(100);
        expect(screen.getByText('01:40 / 04:00')).toBeInTheDocument();
    });

    it('locks the next clip until this one is watched', () => {
        renderPlayer({ items: [clip(1), clip(2)] });
        expect(screen.getByRole('button', { name: /คลิปถัดไป/ })).toBeDisabled();
    });

    it('space toggles play and the arrow keys seek within the allowed range', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1, { maxPositionSec: 3 })] });
        const region = screen.getByRole('region', { name: 'วิดีโอ: คลิปที่ 1' });
        region.focus();
        await user.keyboard(' ');
        expect(mockMedia.play).toHaveBeenCalledTimes(1);
        await user.keyboard('{ArrowRight}');
        expect(mockMedia.seek).toHaveBeenLastCalledWith(3);
    });
});

describe('progress saves', () => {
    it('posts watched time on pause', async () => {
        jest.useFakeTimers();
        renderPlayer({ items: [clip(1)] });
        act(() => mockEvents.onPlayState(true));
        for (let i = 1; i <= 8; i += 1) act(() => mockEvents.onTime(i * 0.25, 240));
        act(() => mockEvents.onPlayState(false));
        await act(async () => {
            jest.advanceTimersByTime(3000);
        });
        expect(apiFetch).toHaveBeenCalledWith('/api/media/progress', {
            method: 'POST',
            body: { mediaCourseId: 6, mediaItemId: 11, courseId: 54, position: 2, watchedDelta: 2, duration: 240 },
        });
    });
});

describe('server completion', () => {
    it('a save that comes back completed marks the clip done and unlocks the next one', async () => {
        jest.useFakeTimers();
        apiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            data: { progress: { mediaItemId: 11, maxPositionSec: 235, completed: true }, courseCompleted: false, courseProgressPercent: 50 },
        });
        renderPlayer({ items: [clip(1), clip(2)] });
        expect(screen.getByText('0/2 คลิป')).toBeInTheDocument();
        act(() => mockEvents.onPlayState(true));
        for (let i = 1; i <= 8; i += 1) act(() => mockEvents.onTime(i * 0.25, 240));
        act(() => mockEvents.onPlayState(false));
        await act(async () => {
            jest.advanceTimersByTime(3000);
        });
        expect(screen.getByText('1/2 คลิป')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'คลิปถัดไป' })).toBeEnabled();
    });
});

describe('AI tab (B4.1)', () => {
    it('a time the answer cites seeks the video, clamped by no-skip', async () => {
        const user = userEvent.setup();
        window.HTMLElement.prototype.scrollTo = jest.fn();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { content: 'ดูที่ 00:30 และ 03:00' } });
        renderPlayer({ items: [clip(1, { maxPositionSec: 100 })], initialTab: 'ai' });
        await user.click(screen.getByRole('button', { name: 'เริ่มใหม่' }));
        await user.click(screen.getByRole('button', { name: 'สรุปคลิปนี้' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ method: 'POST' }));
        expect(apiFetch.mock.calls.at(-1)[1].body.context).toMatchObject({ courseTitle: 'การนำเสนออย่างมั่นใจ', lessonTitle: 'คลิปที่ 1', activeLessonIndex: 1, totalLessons: 1 });
        await user.click(await screen.findByRole('button', { name: 'ไปที่ 00:30' }));
        expect(mockMedia.seek).toHaveBeenLastCalledWith(30);
        await user.click(screen.getByRole('button', { name: 'ไปที่ 03:00' }));
        expect(mockMedia.seek).toHaveBeenLastCalledWith(100);
        expect(screen.getAllByText('ยังข้ามไปช่วงนี้ไม่ได้').length).toBeGreaterThan(0);
    });
});

describe('course completion hand-off (B5.1)', () => {
    it('the save that completes the course + the last clip ending → /courses/54/complete', async () => {
        jest.useFakeTimers();
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { progress: { mediaItemId: 11, maxPositionSec: 240, completed: true }, courseCompleted: true } });
        renderPlayer({ items: [clip(1)], noSkip: false });
        act(() => mockEvents.onPlayState(true));
        for (let i = 1; i <= 8; i += 1) act(() => mockEvents.onTime(i * 0.25, 240));
        act(() => mockEvents.onPlayState(false));
        await act(async () => {
            jest.advanceTimersByTime(3000);
        });
        expect(mockPush).not.toHaveBeenCalled();
        act(() => mockEvents.onEnded());
        expect(mockPush).toHaveBeenCalledWith('/courses/54/complete');
    });

    it('a course finished before this visit offers the summary instead of jumping there', () => {
        renderPlayer({ items: [clip(1, { maxPositionSec: 240, completed: true })], noSkip: false });
        act(() => mockEvents.onEnded());
        expect(mockPush).not.toHaveBeenCalled();
        expect(screen.getByRole('link', { name: 'ดูสรุปการเรียนจบ' })).toHaveAttribute('href', '/courses/54/complete');
    });
});

describe('next-clip countdown (B3.4)', () => {
    it('counts down from 5 and opens the next clip', async () => {
        jest.useFakeTimers();
        renderPlayer({ items: [clip(1), clip(2)], noSkip: false });
        act(() => mockEvents.onEnded());
        const countdown = screen.getByRole('group', { name: '02 · คลิปที่ 2' });
        expect(within(countdown).getByText('คลิปถัดไป')).toBeInTheDocument();
        expect(screen.getByRole('progressbar', { name: 'เล่นคลิปถัดไปใน 5 วินาที' })).toBeInTheDocument();
        act(() => jest.advanceTimersByTime(2000));
        expect(screen.getByRole('progressbar', { name: 'เล่นคลิปถัดไปใน 3 วินาที' })).toBeInTheDocument();
        act(() => jest.advanceTimersByTime(3000));
        expect(screen.getByText('คลิป 2 จาก 2')).toBeInTheDocument();
        expect(mockMedia.play).toHaveBeenCalled();
    });

    it('cancel stops it on the current clip', async () => {
        jest.useFakeTimers();
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        renderPlayer({ items: [clip(1), clip(2)], noSkip: false });
        act(() => mockEvents.onEnded());
        await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
        act(() => jest.advanceTimersByTime(10000));
        expect(screen.getByText('คลิป 1 จาก 2')).toBeInTheDocument();
        expect(screen.queryByRole('progressbar', { name: /เล่นคลิปถัดไปใน/ })).toBeNull();
    });

    it('no countdown when the last clip ends — a replay instead', () => {
        renderPlayer({ items: [clip(1)], noSkip: false });
        act(() => mockEvents.onEnded());
        expect(screen.getByRole('button', { name: 'ดูคลิปนี้อีกครั้ง' })).toBeInTheDocument();
    });
});

describe('media errors (B6.2 / B6.3)', () => {
    it('network → retry; removed → back to the course', async () => {
        const user = userEvent.setup();
        renderPlayer({ items: [clip(1)] });
        act(() => mockEvents.onError('network'));
        expect(screen.getByText('โหลดวิดีโอไม่สำเร็จ')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(screen.queryByText('โหลดวิดีโอไม่สำเร็จ')).toBeNull();
        act(() => mockEvents.onError('removed'));
        expect(screen.getByText('วิดีโอนี้ไม่พร้อมใช้งาน')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปหน้าคอร์ส' })).toHaveAttribute('href', '/courses/54');
        act(() => mockEvents.onError('forbidden'));
        expect(screen.getByText('คุณไม่มีสิทธิ์ดูวิดีโอนี้')).toBeInTheDocument();
    });
});

describe('blocked (403 codes)', () => {
    it.each([
        ['PENDING_APPROVAL', 'การลงทะเบียนยังรอการอนุมัติ'],
        ['LEARN_WINDOW_NOT_STARTED', 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้'],
        ['LEARN_WINDOW_EXPIRED', 'หมดช่วงเวลาเรียนของรอบนี้แล้ว'],
    ])('%s shows the backend message and a way back', (code, message) => {
        render(<PlayerBlocked course={course} code={code} message={message} />);
        expect(screen.getByRole('status')).toHaveTextContent(message);
        expect(screen.getByRole('link', { name: 'กลับไปหน้าคอร์ส' })).toHaveAttribute('href', '/courses/54');
    });

    it('falls back to its own copy when the backend sends none', () => {
        render(<PlayerBlocked course={course} code="LEARN_WINDOW_EXPIRED" message={null} />);
        expect(screen.getByRole('status')).toHaveTextContent('หมดช่วงเวลาเรียนของรอบนี้แล้ว');
    });
});

describe('useCountdown', () => {
    it('ticks, finishes once, and restarts from full after a cancel', () => {
        jest.useFakeTimers();
        const onDone = jest.fn();
        const { result, rerender } = renderHook((props) => useCountdown(props), { initialProps: { active: true, seconds: 3, onDone } });
        expect(result.current).toBe(3);
        act(() => jest.advanceTimersByTime(1000));
        expect(result.current).toBe(2);
        rerender({ active: false, seconds: 3, onDone });
        act(() => jest.advanceTimersByTime(5000));
        expect(onDone).not.toHaveBeenCalled();
        rerender({ active: true, seconds: 3, onDone });
        expect(result.current).toBe(3);
        act(() => jest.advanceTimersByTime(3000));
        expect(onDone).toHaveBeenCalledTimes(1);
        act(() => jest.advanceTimersByTime(3000));
        expect(onDone).toHaveBeenCalledTimes(1);
    });
});
