/**
 * @jest-environment node
 */
import { SEEK_SLACK, advanceFurthest, allowedMax, clampSeek } from './seek';
import { RESUME_MIN_SECONDS, resumeDecision, resumeTarget } from './resume';
import { canOpen, courseCounts, lessonStates } from './playlist';
import { formatTime, parseIdParam, parseStartParam } from './time';
import { embedUrl, errorKind, readMessage, YOUTUBE_ORIGIN } from './youtube';
import { notePosition } from './notesApi';
import { playerStrings } from './strings';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

describe('no-skip clamp', () => {
    it('free courses and completed clips have no limit', () => {
        expect(allowedMax({ noSkip: false, completed: false, furthest: 10 })).toBe(Infinity);
        expect(allowedMax({ noSkip: true, completed: true, furthest: 10 })).toBe(Infinity);
        expect(allowedMax({ noSkip: true, completed: false, furthest: 42.5 })).toBe(42.5);
        expect(allowedMax({ noSkip: true, completed: false, furthest: -3 })).toBe(0);
        expect(allowedMax({ noSkip: true, completed: false, furthest: 'abc' })).toBe(0);
    });

    it('blocks a seek past the furthest point and pulls it back to that point', () => {
        expect(clampSeek(200, { allowed: 60, duration: 240 })).toEqual({ time: 60, blocked: true });
        // within the slack is fine (keyboard rounding)
        expect(clampSeek(60 + SEEK_SLACK, { allowed: 60, duration: 240 })).toEqual({ time: 60 + SEEK_SLACK, blocked: false });
    });

    it('always allows seeking back, and clamps to [0, duration]', () => {
        expect(clampSeek(10, { allowed: 60, duration: 240 })).toEqual({ time: 10, blocked: false });
        expect(clampSeek(-50, { allowed: 60, duration: 240 })).toEqual({ time: 0, blocked: false });
        expect(clampSeek(999, { allowed: Infinity, duration: 240 })).toEqual({ time: 240, blocked: false });
        expect(clampSeek(Number.NaN, { allowed: 60 })).toEqual({ time: 0, blocked: false });
        expect(clampSeek('1e9', { allowed: 0, duration: 240 })).toEqual({ time: 0, blocked: true });
    });

    it('extends the furthest point only through continuous playback', () => {
        expect(advanceFurthest({ furthest: 10, previous: 10, current: 10.25 })).toBe(10.25);
        // a jump is a seek, not watching
        expect(advanceFurthest({ furthest: 10, previous: 10, current: 50 })).toBe(10);
        // rewatching behind the frontier does not move it
        expect(advanceFurthest({ furthest: 100, previous: 20, current: 20.5 })).toBe(100);
        // backwards step
        expect(advanceFurthest({ furthest: 10, previous: 10, current: 5 })).toBe(10);
        expect(advanceFurthest({ furthest: 10, previous: null, current: 11 })).toBe(10);
    });
});

describe('resume prompt (B3.1)', () => {
    it('prompts when a clip was partly watched', () => {
        expect(resumeDecision({ position: 250, duration: 520 })).toEqual({ mode: 'prompt', at: 250 });
    });

    it('starts at 0 when there is nothing to resume, the clip is done or nearly done', () => {
        expect(resumeDecision({ position: RESUME_MIN_SECONDS - 1, duration: 520 })).toMatchObject({ mode: 'start', at: 0 });
        expect(resumeDecision({ position: 300, duration: 520, completed: true })).toMatchObject({ mode: 'start', at: 0 });
        expect(resumeDecision({ position: 500, duration: 520 })).toMatchObject({ mode: 'start', at: 0 });
    });

    it('a ?t= deep link wins and is clamped by no-skip', () => {
        expect(resumeDecision({ position: 250, duration: 520, startAt: 30, allowed: 250 })).toEqual({ mode: 'start', at: 30, blocked: false });
        expect(resumeDecision({ position: 250, duration: 520, startAt: 400, allowed: 250 })).toEqual({ mode: 'start', at: 250, blocked: true });
        expect(resumeDecision({ position: 0, duration: 520, startAt: 9999, allowed: Infinity })).toEqual({ mode: 'start', at: 520, blocked: false });
    });

    it('maps the two choices to a time', () => {
        expect(resumeTarget('resume', 250)).toBe(250);
        expect(resumeTarget('restart', 250)).toBe(0);
        expect(resumeTarget('resume', 'x')).toBe(0);
    });
});

describe('lesson states', () => {
    const items = [
        { key: 1, completed: true },
        { key: 2, completed: false },
        { key: 3, completed: false },
        { key: 4, completed: true },
    ];

    it('locks everything after the first unfinished clip under no-skip, except finished ones', () => {
        const states = lessonStates(items, 2, true);
        expect(states.map((st) => st.status)).toEqual(['done', 'notStarted', 'locked', 'done']);
        expect(states[1].current).toBe(true);
        expect(canOpen(states, 2)).toBe(false);
        expect(canOpen(states, 3)).toBe(true);
        expect(canOpen(states, 9)).toBe(false);
    });

    it('locks nothing in a free course', () => {
        expect(lessonStates(items, 1, false).map((st) => st.status)).toEqual(['done', 'notStarted', 'notStarted', 'done']);
    });

    it('counts done / total for the top bar', () => {
        expect(courseCounts(items)).toEqual({ done: 2, total: 4, percent: 50 });
        expect(courseCounts([])).toEqual({ done: 0, total: 0, percent: 0 });
    });
});

describe('url params', () => {
    it.each([['90', 90], ['0', 0], ['86400', 86400]])('t=%p → %p', (raw, value) => {
        expect(parseStartParam(raw)).toBe(value);
    });
    it.each(['-5', '1e3', '0x10', '90s', '86401', '', ' 9', undefined, null, '9999999'])('t=%p is ignored', (raw) => {
        expect(parseStartParam(raw)).toBeNull();
    });
    it('clip ids must be positive integers', () => {
        expect(parseIdParam('6')).toBe(6);
        expect(parseIdParam(['7', '8'])).toBe(7);
        expect(parseIdParam('0')).toBeNull();
        expect(parseIdParam('6;drop')).toBeNull();
    });
    it('formats times', () => {
        expect(formatTime(250)).toBe('04:10');
        expect(formatTime(3725)).toBe('1:02:05');
        expect(formatTime(-1)).toBe('00:00');
        expect(formatTime('x')).toBe('00:00');
    });
    it('note positions are whole seconds within the API range', () => {
        expect(notePosition(94.9)).toBe(94);
        expect(notePosition(-1)).toBeNull();
        expect(notePosition(Number.NaN)).toBeNull();
        expect(notePosition(1e9)).toBe(86400);
    });
});

describe('youtube embed', () => {
    it('uses youtube-nocookie, the JS API, no autoplay and no YouTube controls', () => {
        const url = new URL(embedUrl('M7lc1UVf-VE', { origin: 'http://localhost:3000', start: 30.7 }));
        expect(url.origin).toBe('https://www.youtube-nocookie.com');
        expect(url.pathname).toBe('/embed/M7lc1UVf-VE');
        expect(url.searchParams.get('enablejsapi')).toBe('1');
        expect(url.searchParams.get('controls')).toBe('0');
        expect(url.searchParams.get('disablekb')).toBe('1');
        expect(url.searchParams.get('start')).toBe('30');
        expect(url.searchParams.has('autoplay')).toBe(false);
    });

    it('refuses an id that is not a YouTube id', () => {
        expect(embedUrl('../../evil')).toBeNull();
        expect(embedUrl('javascript:x')).toBeNull();
    });

    it('accepts messages only from our own frame on the YouTube origin', () => {
        const frame = {};
        const data = JSON.stringify({ event: 'onStateChange', info: 0 });
        expect(readMessage({ origin: YOUTUBE_ORIGIN, source: frame, data }, frame)).toEqual({ event: 'onStateChange', info: 0 });
        expect(readMessage({ origin: 'https://evil.example', source: frame, data }, frame)).toBeNull();
        expect(readMessage({ origin: YOUTUBE_ORIGIN, source: {}, data }, frame)).toBeNull();
        expect(readMessage({ origin: YOUTUBE_ORIGIN, source: frame, data: 'not json' }, frame)).toBeNull();
        expect(readMessage({ origin: YOUTUBE_ORIGIN, source: frame, data: '{bad' }, frame)).toBeNull();
    });

    it('maps removed / private / not-embeddable to B6.3 and the rest to B6.2', () => {
        expect(errorKind(100)).toBe('removed');
        expect(errorKind(150)).toBe('removed');
        expect(errorKind(5)).toBe('network');
    });
});

describe('strings', () => {
    it('th and en have the same keys of the same kind', () => {
        const { th, en } = playerStrings;
        expect(Object.keys(en).sort()).toEqual(Object.keys(th).sort());
        for (const key of Object.keys(th)) expect(typeof en[key]).toBe(typeof th[key]);
    });
});
