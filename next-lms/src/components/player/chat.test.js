/**
 * @jest-environment node
 */
import {
    RATE_COOLDOWN_SECONDS, buildChatContext, chatReducer, classifyChatResult, historyFor, initialChat, parseTimestamps, questionWithPosition,
} from './chat';

const send = (state, text, sent) => chatReducer(state, { type: 'send', text, sent });

describe('parseTimestamps', () => {
    it('finds mm:ss and h:mm:ss in reading order, once each', () => {
        expect(parseTimestamps('ดูที่ 00:51 แล้ว 02:12 และ 00:51 อีกครั้ง ถึง 1:02:05')).toEqual([51, 132, 3725]);
    });
    it('ignores what is not a clip time', () => {
        expect(parseTimestamps('อัตรา 12:75 หรือ 1:2:3 หรือ 3.14 หรือ 2026-11-14 10:30:99')).toEqual([]);
        expect(parseTimestamps(null)).toEqual([]);
    });
    it('drops times past the end of the clip and caps the count', () => {
        expect(parseTimestamps('00:10 03:00 09:59', { duration: 240 })).toEqual([10, 180]);
        expect(parseTimestamps('00:01 00:02 00:03 00:04', { max: 2 })).toEqual([1, 2]);
    });
});

describe('classifyChatResult', () => {
    it('an answer, or B4.2 when the answer is empty', () => {
        expect(classifyChatResult({ ok: true, status: 200, data: { content: ' สรุป ' } })).toEqual({ type: 'answer', text: 'สรุป' });
        expect(classifyChatResult({ ok: true, status: 200, data: {} })).toEqual({ type: 'unavailable' });
    });
    it('provider down, 5xx or network → B4.2 unavailable', () => {
        for (const status of [0, 500, 502, 503]) {
            expect(classifyChatResult({ ok: false, status, error: { message: 'คีย์ AI ปัจจุบันยังไม่พร้อมใช้งาน' } })).toEqual({ type: 'unavailable' });
        }
    });
    it('429 → rate limited with the backend text and a cooldown', () => {
        expect(classifyChatResult({ ok: false, status: 429, error: { message: 'ส่งข้อความถี่เกินไป' } }))
            .toEqual({ type: 'rateLimited', message: 'ส่งข้อความถี่เกินไป', seconds: RATE_COOLDOWN_SECONDS });
        expect(classifyChatResult({ ok: false, status: 429, error: { retryAfter: 12 } }).seconds).toBe(12);
    });
    it('aborted and other errors', () => {
        expect(classifyChatResult({ ok: false, status: 0, error: { code: 'ABORTED' } })).toEqual({ type: 'aborted' });
        expect(classifyChatResult({ ok: false, status: 400, error: { message: 'Message content is required' } }))
            .toEqual({ type: 'error', message: 'Message content is required', status: 400 });
    });
});

describe('chat state machine', () => {
    it('send → thinking → answer (with cited times)', () => {
        let state = send(initialChat, '  สรุปคลิปนี้ ', 'สรุปคลิปนี้ + ตำแหน่ง');
        expect(state.status).toBe('thinking');
        expect(state.messages).toEqual([{ id: 'q1', role: 'user', text: 'สรุปคลิปนี้', sent: 'สรุปคลิปนี้ + ตำแหน่ง' }]);
        // a second send while thinking is ignored
        expect(send(state, 'อีกคำถาม')).toBe(state);
        state = chatReducer(state, { type: 'resolve', id: 'q1', outcome: { type: 'answer', text: 'ดู 00:51 และ 02:12' }, duration: 240 });
        expect(state.status).toBe('idle');
        expect(state.pending).toBeNull();
        expect(state.messages[1]).toMatchObject({ role: 'assistant', text: 'ดู 00:51 และ 02:12', times: [51, 132] });
    });

    it('ignores a stale answer for an older question', () => {
        const state = send(initialChat, 'ก');
        expect(chatReducer(state, { type: 'resolve', id: 'q0', outcome: { type: 'answer', text: 'x' } })).toBe(state);
    });

    it('B4.2 unavailable → retry asks the same question again without a second bubble', () => {
        let state = send(initialChat, 'ขอแบบฝึกหัด');
        state = chatReducer(state, { type: 'resolve', id: 'q1', outcome: { type: 'unavailable' } });
        expect(state.status).toBe('unavailable');
        expect(state.notice).toEqual({ kind: 'unavailable' });
        state = chatReducer(state, { type: 'retry' });
        expect(state.status).toBe('thinking');
        expect(state.notice).toBeNull();
        expect(state.messages.filter((m) => m.role === 'user')).toHaveLength(1);
        expect(state.pending.id).toBe('q1');
    });

    it('rate limited blocks sending and retry until the cooldown ends', () => {
        let state = send(initialChat, 'ก');
        state = chatReducer(state, { type: 'resolve', id: 'q1', outcome: { type: 'rateLimited', message: 'ช้าลงหน่อย', seconds: 60 } });
        expect(state.status).toBe('rateLimited');
        expect(chatReducer(state, { type: 'retry' })).toBe(state);
        expect(send(state, 'ข')).toBe(state);
        state = chatReducer(state, { type: 'cooled' });
        expect(state.notice.cooled).toBe(true);
        expect(chatReducer(state, { type: 'retry' }).status).toBe('thinking');
    });

    it('error keeps the backend message; aborted returns to idle', () => {
        let state = chatReducer(send(initialChat, 'ก'), { type: 'resolve', id: 'q1', outcome: { type: 'error', message: 'ข้อความยาวเกินไป' } });
        expect(state.notice).toEqual({ kind: 'error', message: 'ข้อความยาวเกินไป' });
        state = chatReducer(send(initialChat, 'ก'), { type: 'resolve', id: 'q1', outcome: { type: 'aborted' } });
        expect(state.status).toBe('idle');
    });

    it('rejects empty questions and caps their length', () => {
        expect(send(initialChat, '   ')).toBe(initialChat);
        expect(send(initialChat, 'x'.repeat(5000)).messages[0].text).toHaveLength(1000);
    });
});

describe('what is sent', () => {
    it('history uses the sent text for questions and keeps the last turns', () => {
        const messages = [
            { id: 'q1', role: 'user', text: 'ก', sent: 'ก (04:10)' },
            { id: 'a2', role: 'assistant', text: 'ตอบ' },
        ];
        expect(historyFor(messages)).toEqual([{ role: 'user', content: 'ก (04:10)' }, { role: 'assistant', content: 'ตอบ' }]);
    });

    it('the question carries the playhead and the line being shown', () => {
        const text = questionWithPosition('อธิบายช่วงนี้อีกครั้ง', { time: 250, line: 'คราวนี้เลือกน้อยกว่า' });
        expect(text).toContain('อธิบายช่วงนี้อีกครั้ง');
        expect(text).toContain('04:10');
        expect(text).toContain('คราวนี้เลือกน้อยกว่า');
    });

    it('context has titles and position only, plus the YouTube id for its transcript', () => {
        const items = [{ key: 1, title: 'คลิปแรก', completed: true }, { key: 2, mediaItemId: 6, title: 'คลิปสอง', type: 'YOUTUBE', youtubeId: 'M7lc1UVf-VE' }];
        const context = buildChatContext({ course: { id: 54, title: 'คอร์ส', mediaCourseId: 6 }, item: items[1], index: 1, items });
        expect(context).toEqual({
            intent: 'course_detail',
            courseId: 54,
            mediaCourseId: 6,
            mediaItemId: 6,
            pagePath: '/courses/54/play',
            courseTitle: 'คอร์ส',
            lessonTitle: 'คลิปสอง',
            activeLessonIndex: 2,
            totalLessons: 2,
            lessonOutline: [{ index: 1, title: 'คลิปแรก', status: 'completed' }, { index: 2, title: 'คลิปสอง', status: '' }],
            youtubeUrl: 'M7lc1UVf-VE',
            useVideoTranscript: true,
        });
        expect(buildChatContext({ course: { id: 54 }, item: { title: 'x', type: 'MP4' }, index: 0, items: [] })).not.toHaveProperty('youtubeUrl');
    });
});
