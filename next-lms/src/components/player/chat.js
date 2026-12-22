// The player's "ถาม AI" tab (B4.1 / B4.2): pure helpers + the chat reducer.
//
// POST /api/chat answers 200 { content, meta } or { error: "<Thai text>" }
// with 400 / 429 (18 per minute per user, no Retry-After) / 5xx. The answer is
// rendered through the safe <Markdown> (React elements, never HTML).

import { formatTime } from './time';

export const MAX_QUESTION = 1000;
export const MAX_ANSWER = 8000;
export const HISTORY_TURNS = 10;
export const RATE_COOLDOWN_SECONDS = 60;
export const MAX_TIME_LINKS = 6;

/** Suggested questions (Learner/SuggestChip); a chip sends its text as the question. */
export const SUGGESTIONS = ['สรุปคลิปนี้', 'อธิบายช่วงนี้อีกครั้ง', 'ขอแบบฝึกหัด'];

/**
 * Times an answer cites ("00:51", "1:02:05"), in reading order, without
 * duplicates, at most `max`, and not past the clip's end.
 */
export function parseTimestamps(text, { duration = null, max = MAX_TIME_LINKS } = {}) {
    const source = typeof text === 'string' ? text : '';
    const pattern = /(^|[^\d:])(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)(?![\d:])/g;
    const seen = new Set();
    const out = [];
    const limit = Number(duration) > 0 ? Number(duration) + 1 : Infinity;
    let match = pattern.exec(source);
    while (match && out.length < max) {
        const hours = match[2] ? Number(match[2]) : 0;
        const seconds = hours * 3600 + Number(match[3]) * 60 + Number(match[4]);
        if (seconds <= limit && !seen.has(seconds)) {
            seen.add(seconds);
            out.push(seconds);
        }
        match = pattern.exec(source);
    }
    return out;
}

/** apiFetch result → what the panel shows. */
export function classifyChatResult(result) {
    if (result?.ok) {
        const text = String(result.data?.content ?? '').trim().slice(0, MAX_ANSWER);
        return text ? { type: 'answer', text } : { type: 'unavailable' };
    }
    const code = result?.error?.code;
    if (code === 'ABORTED') return { type: 'aborted' };
    const status = Number(result?.status) || 0;
    if (status === 429) {
        const retryAfter = Number(result?.error?.retryAfter);
        return {
            type: 'rateLimited',
            message: result?.error?.message || null,
            seconds: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : RATE_COOLDOWN_SECONDS,
        };
    }
    // Network down, provider missing (503) or failing (5xx): B4.2.
    if (status === 0 || status >= 500) return { type: 'unavailable' };
    return { type: 'error', message: result?.error?.message || null, status };
}

/**
 * What the model is told about where the learner is. The ids let /api/chat
 * check the enrolment and load this clip's stored (Thai) transcript with its
 * times server-side; the client never sends transcript text as context.
 */
export function buildChatContext({ course, item, index, items }) {
    const context = {
        intent: 'course_detail',
        courseId: Number(course?.id) || null,
        mediaCourseId: Number(course?.mediaCourseId) || null,
        mediaItemId: Number(item?.mediaItemId) || null,
        pagePath: `/courses/${Number(course?.id)}/play`,
        courseTitle: String(course?.title || '').slice(0, 180),
        lessonTitle: String(item?.title || '').slice(0, 180),
        activeLessonIndex: index + 1,
        totalLessons: Array.isArray(items) ? items.length : 0,
        lessonOutline: (Array.isArray(items) ? items : []).slice(0, 40).map((entry, i) => ({
            index: i + 1,
            title: String(entry.title || '').slice(0, 180),
            status: entry.completed ? 'completed' : '',
        })),
    };
    if (item?.type === 'YOUTUBE' && item.youtubeId) {
        context.youtubeUrl = item.youtubeId;
        context.useVideoTranscript = true;
    }
    return context;
}

/** The text actually sent: the question plus where the learner is in the clip. */
export function questionWithPosition(question, { time = 0, line = '' } = {}) {
    const at = formatTime(time);
    const quote = line ? `: "${String(line).slice(0, 300)}"` : '';
    return `${question}\n\n(ผู้เรียนกำลังดูคลิปนี้ที่เวลา ${at}${quote} — ถ้าอ้างถึงช่วงในคลิป ให้บอกเวลาแบบ mm:ss)`;
}

/** Conversation for the API: the last turns, each as { role, content }. */
export function historyFor(messages, pending) {
    const turns = messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-HISTORY_TURNS * 2)
        .map((m) => ({ role: m.role, content: m.role === 'user' ? m.sent || m.text : m.text }));
    return pending ? [...turns, { role: 'user', content: pending.sent }] : turns;
}

export const initialChat = { messages: [], status: 'idle', notice: null, pending: null, seq: 0 };

/**
 * status: idle | thinking | unavailable (B4.2) | rateLimited | error
 * `pending` is the question waiting for an answer (kept for "ถามอีกครั้ง").
 */
export function chatReducer(state, action) {
    switch (action.type) {
        case 'send': {
            if (state.status === 'thinking') return state;
            const text = String(action.text || '').trim().slice(0, MAX_QUESTION);
            if (!text) return state;
            if (state.status === 'rateLimited' && !state.notice?.cooled) return state;
            const seq = state.seq + 1;
            const pending = { id: `q${seq}`, text, sent: action.sent || text };
            return {
                ...state,
                seq,
                status: 'thinking',
                notice: null,
                pending,
                messages: [...state.messages, { id: pending.id, role: 'user', text, sent: pending.sent }],
            };
        }
        case 'retry':
            if (!state.pending || state.status === 'thinking') return state;
            if (state.status === 'rateLimited' && !state.notice?.cooled) return state;
            return { ...state, status: 'thinking', notice: null };
        case 'resolve': {
            if (state.status !== 'thinking' || action.id !== state.pending?.id) return state;
            const outcome = action.outcome || { type: 'unavailable' };
            if (outcome.type === 'answer') {
                const seq = state.seq + 1;
                return {
                    ...state,
                    seq,
                    status: 'idle',
                    pending: null,
                    messages: [...state.messages, { id: `a${seq}`, role: 'assistant', text: outcome.text, times: parseTimestamps(outcome.text, { duration: action.duration }) }],
                };
            }
            if (outcome.type === 'aborted') return { ...state, status: 'idle', pending: null };
            if (outcome.type === 'rateLimited') {
                return { ...state, status: 'rateLimited', notice: { kind: 'rateLimited', message: outcome.message, seconds: outcome.seconds, cooled: false } };
            }
            if (outcome.type === 'error') return { ...state, status: 'error', notice: { kind: 'error', message: outcome.message } };
            return { ...state, status: 'unavailable', notice: { kind: 'unavailable' } };
        }
        case 'cooled':
            return state.status === 'rateLimited' ? { ...state, notice: { ...state.notice, cooled: true } } : state;
        default:
            return state;
    }
}
