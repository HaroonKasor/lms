/**
 * @jest-environment node
 */
import { BACKOFF_MS, MIN_GAP_MS, SAVE_INTERVAL_MS, createProgressSaver } from './progressSaver';

// A controllable clock + timer queue, so the scheduler is tested without real time.
function harness(responses = []) {
    let now = 1000;
    const timers = [];
    const calls = [];
    const statuses = [];
    const saved = [];
    const queue = [...responses];
    const send = jest.fn(async (payload, meta) => {
        calls.push({ payload, meta, at: now });
        const next = queue.length ? queue.shift() : { ok: true, status: 200, data: { ok: true } };
        return typeof next === 'function' ? next() : next;
    });
    const saver = createProgressSaver({
        send,
        onSaved: (data) => saved.push(data),
        onStatus: (status, info) => statuses.push({ status, info }),
        now: () => now,
        setTimer: (fn, ms) => {
            const id = timers.length + 1;
            timers.push({ id, fn, at: now + ms, live: true });
            return id;
        },
        clearTimer: (id) => {
            const timer = timers.find((t) => t.id === id);
            if (timer) timer.live = false;
        },
    });
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const advance = async (ms) => {
        const target = now + ms;
        for (;;) {
            const due = timers.filter((t) => t.live && t.at <= target).sort((a, b) => a.at - b.at)[0];
            if (!due) break;
            now = due.at;
            due.live = false;
            due.fn();
            await flush();
        }
        now = target;
        await flush();
    };
    // Simulate playback at 4 Hz for `seconds`.
    const play = async (from, seconds) => {
        let position = from;
        for (let i = 0; i < seconds * 4; i += 1) {
            now += 250;
            position += 0.25;
            saver.record({ position, delta: 0.25, duration: 240 });
            await flush();
        }
        return position;
    };
    return { saver, send, calls, statuses, saved, advance, play, flush, time: () => now };
}

describe('progress save scheduler', () => {
    it('throttles playback saves to one per interval, carrying the watched time', async () => {
        const h = harness();
        await h.play(0, 40);
        // 40 s of playback at a 15 s interval → 2 sends, never more.
        expect(h.calls).toHaveLength(2);
        expect(h.calls[1].at - h.calls[0].at).toBeGreaterThanOrEqual(SAVE_INTERVAL_MS);
        expect(h.calls[0].payload.watchedDelta).toBeCloseTo(15, 0);
        expect(h.calls[0].payload).toMatchObject({ duration: 240 });
        expect(h.calls.every((c) => c.meta.keepalive === false)).toBe(true);
    });

    it('flushes on pause / end, but never closer than the minimum gap', async () => {
        const h = harness();
        await h.play(0, 16); // one interval save
        expect(h.calls).toHaveLength(1);
        await h.play(16, 1);
        h.saver.flush('pause');
        await h.flush();
        // only ~1 s since the last send → coalesced until the gap has passed
        expect(h.calls).toHaveLength(1);
        await h.advance(MIN_GAP_MS);
        expect(h.calls).toHaveLength(2);
        expect(h.calls[1].meta.reason).toBe('pause');
        // nothing new → a second flush sends nothing
        h.saver.flush('ended');
        await h.advance(MIN_GAP_MS);
        expect(h.calls).toHaveLength(2);
    });

    it('sends straight away on tab hide with keepalive', async () => {
        const h = harness();
        await h.play(0, 5);
        h.saver.flushOnHide();
        await h.flush();
        expect(h.calls).toHaveLength(1);
        expect(h.calls[0].meta).toMatchObject({ keepalive: true, reason: 'hide' });
        expect(h.calls[0].payload.watchedDelta).toBeCloseTo(5, 1);
    });

    it('retries with a growing backoff and loses no watched time', async () => {
        const fail = { ok: false, status: 503, error: { code: 'INTERNAL_ERROR' } };
        const h = harness([fail, { ok: false, status: 0, error: { code: 'NETWORK_ERROR' } }]);
        await h.play(0, 15);
        expect(h.calls).toHaveLength(1);
        expect(h.statuses.at(-1)).toMatchObject({ status: 'retrying' });
        // keep watching while it retries
        await h.play(15, 1);
        await h.advance(BACKOFF_MS[0]);
        expect(h.calls).toHaveLength(2);
        await h.advance(BACKOFF_MS[1]);
        expect(h.calls).toHaveLength(3);
        // the successful retry carries everything watched since the last success
        expect(h.calls[2].payload.watchedDelta).toBeGreaterThan(h.calls[0].payload.watchedDelta);
        expect(h.statuses.at(-1).status).toBe('ok');
        expect(h.saved).toHaveLength(1);
    });

    it('honours Retry-After on 429', async () => {
        const h = harness([{ ok: false, status: 429, error: { code: 'RATE_LIMITED', retryAfter: 30 } }]);
        await h.play(0, 15);
        await h.advance(BACKOFF_MS[0]);
        expect(h.calls).toHaveLength(1);
        await h.advance(30000);
        expect(h.calls).toHaveLength(2);
    });

    it('honours Retry-After on 503', async () => {
        const h = harness([{ ok: false, status: 503, error: { code: 'MAINTENANCE', retryAfter: 30 } }]);
        await h.play(0, 15);
        await h.advance(BACKOFF_MS[0]);
        expect(h.calls).toHaveLength(1);
        await h.advance(30000);
        expect(h.calls).toHaveLength(2);
    });

    it('caps a huge Retry-After at 120 s', async () => {
        const h = harness([{ ok: false, status: 503, error: { code: 'MAINTENANCE', retryAfter: 3600 } }]);
        await h.play(0, 15);
        await h.advance(119000);
        expect(h.calls).toHaveLength(1);
        await h.advance(1500);
        expect(h.calls).toHaveLength(2);
    });

    it('409 PROGRESS_BUSY retries with backoff, keeps the watched time, then saves it', async () => {
        const h = harness([{ ok: false, status: 409, error: { code: 'PROGRESS_BUSY', message: 'busy' } }]);
        await h.play(0, 15);
        expect(h.calls).toHaveLength(1);
        expect(h.statuses.at(-1)).toMatchObject({ status: 'retrying' });
        expect(h.saver.snapshot().stopped).toBe(false);
        expect(h.saver.snapshot().pendingDelta).toBeGreaterThan(14);
        await h.advance(BACKOFF_MS[0]);
        expect(h.calls).toHaveLength(2);
        expect(h.calls[1].payload.watchedDelta).toBeGreaterThanOrEqual(h.calls[0].payload.watchedDelta);
        expect(h.statuses.at(-1).status).toBe('ok');
        expect(h.saved).toHaveLength(1);
    });

    it('a 409 with another code is still permanent (stopped)', async () => {
        const h = harness([{ ok: false, status: 409, error: { code: 'CONFLICT', message: 'x' } }]);
        await h.play(0, 15);
        expect(h.statuses.at(-1)).toMatchObject({ status: 'stopped' });
        await h.advance(120000);
        expect(h.calls).toHaveLength(1);
    });

    it('gives up after the backoff list and waits for a manual retry', async () => {
        const fail = { ok: false, status: 500, error: { code: 'INTERNAL_ERROR' } };
        const h = harness(Array(BACKOFF_MS.length + 1).fill(fail));
        await h.play(0, 15);
        for (const ms of BACKOFF_MS) await h.advance(ms);
        expect(h.calls).toHaveLength(BACKOFF_MS.length + 1);
        expect(h.statuses.at(-1).status).toBe('failed');
        await h.advance(120000);
        expect(h.calls).toHaveLength(BACKOFF_MS.length + 1);
        h.saver.retryNow();
        await h.flush();
        expect(h.calls).toHaveLength(BACKOFF_MS.length + 2);
        expect(h.statuses.at(-1).status).toBe('ok');
    });

    it('stops for good on a permanent refusal (403) and keeps the server message', async () => {
        const h = harness([{ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'หมดช่วงเวลาเรียน' } }]);
        await h.play(0, 15);
        expect(h.statuses.at(-1)).toMatchObject({ status: 'stopped', info: { error: { message: 'หมดช่วงเวลาเรียน' } } });
        await h.play(15, 30);
        h.saver.flushOnHide();
        h.saver.retryNow();
        await h.advance(120000);
        expect(h.calls).toHaveLength(1);
    });

    it('keeps one request in flight and queues a flush behind it', async () => {
        let release;
        const slow = () => new Promise((resolve) => {
            release = () => resolve({ ok: true, status: 200, data: {} });
        });
        const h = harness([slow]);
        await h.play(0, 15);
        expect(h.calls).toHaveLength(1);
        await h.play(15, 4);
        h.saver.flush('pause');
        h.saver.flushOnHide();
        await h.flush();
        expect(h.calls).toHaveLength(1);
        release();
        await h.flush();
        await h.advance(MIN_GAP_MS);
        expect(h.calls).toHaveLength(2);
        expect(h.calls[1].payload.watchedDelta).toBeCloseTo(4, 1);
    });

    it('flushes the remainder with keepalive when the clip is switched (dispose)', async () => {
        const h = harness();
        await h.play(0, 6);
        h.saver.dispose();
        await h.flush();
        expect(h.calls).toHaveLength(1);
        expect(h.calls[0].meta).toMatchObject({ keepalive: true, reason: 'switch' });
        // disposed: no more timers or sends
        h.saver.record({ position: 30, delta: 20 });
        await h.advance(60000);
        expect(h.calls).toHaveLength(1);
    });
});
