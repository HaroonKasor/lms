/** @jest-environment node */
// Certificate-fraud guard: client watchedDelta is only a claim.
import { creditedWatchSeconds, isItemWatched, BEACON_TOLERANCE_SEC, FIRST_BEACON_CREDIT_SEC } from './progress';
import { updateProgress } from './service';

function fakeDb({ durationSec = 120, seekPolicy = 'FREE' } = {}) {
    let row = null;
    const db = {
        mediaCourse: { findUnique: jest.fn(async () => ({ id: 2, seekPolicy, completionMode: 'ALL_ITEMS', items: [{ mediaItemId: 4, mediaItem: { durationSec } }] })) },
        mediaItem: { findUnique: jest.fn(async () => ({ id: 4, durationSec })) },
        mediaProgress: {
            findUnique: jest.fn(async () => (row ? { ...row } : null)),
            upsert: jest.fn(async ({ create, update }) => {
                row = { userId: 5, mediaCourseId: 2, mediaItemId: 4, ...(row ? { ...row, ...update } : create), updatedAt: new Date(db.clock) };
                return { ...row };
            }),
            findMany: jest.fn(async () => (row ? [{ ...row }] : [])),
        },
        course: { findFirst: jest.fn(async () => null) },
        clock: Date.parse('2026-11-14T03:00:00Z'),
        get row() { return row; },
    };
    return db;
}

const beacon = (db, { position, watchedDelta, durationSec }) => updateProgress({
    userId: 5, mediaCourseId: 2, mediaItemId: 4, position, watchedDelta, durationSec, now: new Date(db.clock),
}, db);

describe('creditedWatchSeconds', () => {
    const t0 = new Date('2026-11-14T03:00:00Z');
    test('first beacon is capped', () => {
        expect(creditedWatchSeconds({ watchedDelta: 15, now: t0 })).toBe(15);
        expect(creditedWatchSeconds({ watchedDelta: 9999, now: t0 })).toBe(FIRST_BEACON_CREDIT_SEC);
    });
    test('later beacons are capped by wall-clock time since the previous one (+ tolerance)', () => {
        const previousAt = new Date(t0.getTime() - 15_000);
        expect(creditedWatchSeconds({ watchedDelta: 15, previousAt, now: t0 })).toBe(15);
        expect(creditedWatchSeconds({ watchedDelta: 600, previousAt, now: t0 })).toBe(15 + BEACON_TOLERANCE_SEC);
        expect(creditedWatchSeconds({ watchedDelta: 600, previousAt: t0, now: t0 })).toBe(BEACON_TOLERANCE_SEC);
    });
    test('never more than the clip, never negative', () => {
        const previousAt = new Date(t0.getTime() - 3_600_000);
        expect(creditedWatchSeconds({ watchedDelta: 3600, previousAt, now: t0, durationSec: 100 })).toBe(100);
        expect(creditedWatchSeconds({ watchedDelta: -50, previousAt, now: t0 })).toBe(0);
        expect(creditedWatchSeconds({ watchedDelta: 'abc', now: t0 })).toBe(0);
    });
    test('completion needs the end AND real watch time', () => {
        expect(isItemWatched({ maxPositionSec: 120, watchedSeconds: 20, durationSec: 120 })).toBe(false);
        expect(isItemWatched({ maxPositionSec: 120, watchedSeconds: 96, durationSec: 120 })).toBe(true);
        expect(isItemWatched({ maxPositionSec: 60, watchedSeconds: 120, durationSec: 120 })).toBe(false);
    });
});

describe('updateProgress anti-fraud', () => {
    test('one inflated beacon at the end of the clip does not complete it', async () => {
        const db = fakeDb();
        const result = await beacon(db, { position: 120, watchedDelta: 100000 });
        expect(result.progress.completed).toBe(false);
        expect(db.row.watchedSeconds).toBe(FIRST_BEACON_CREDIT_SEC);
        expect(result.creditedSeconds).toBe(FIRST_BEACON_CREDIT_SEC);
    });

    test('rapid inflated beacons only earn the tolerance each', async () => {
        const db = fakeDb();
        await beacon(db, { position: 10, watchedDelta: 10 });
        for (let i = 0; i < 10; i += 1) {
            db.clock += 1000;
            await beacon(db, { position: 120, watchedDelta: 500 });
        }
        expect(db.row.completed).toBe(false);
        expect(db.row.watchedSeconds).toBeLessThanOrEqual(10 + 10 * (1 + BEACON_TOLERANCE_SEC));
    });

    test('a client-reported duration cannot shorten a clip the server knows', async () => {
        const db = fakeDb({ durationSec: 600 });
        const result = await beacon(db, { position: 2, watchedDelta: 2, durationSec: 2 });
        expect(result.progress.completed).toBe(false);
    });

    test('real paced beacons (15 s each) complete the clip', async () => {
        const db = fakeDb({ durationSec: 120 });
        let position = 0;
        let completed = false;
        for (let i = 0; i < 9 && !completed; i += 1) {
            position = Math.min(120, position + 15);
            const result = await beacon(db, { position, watchedDelta: 15 });
            completed = result.progress.completed;
            db.clock += 15_000;
        }
        expect(completed).toBe(true);
        expect(db.row.watchedSeconds).toBeGreaterThanOrEqual(96);
    });

    test('no-skip clips grow max position only by the credited time (+5 s)', async () => {
        const db = fakeDb({ durationSec: 600, seekPolicy: 'NO_SKIP_UNWATCHED' });
        await beacon(db, { position: 15, watchedDelta: 15 });
        db.clock += 2000;
        await beacon(db, { position: 590, watchedDelta: 575 });
        expect(db.row.maxPositionSec).toBeLessThanOrEqual(15 + 2 + BEACON_TOLERANCE_SEC + 5);
    });
});

test.each([2147483647, 2147483648, 1e308])('FREE progress clamps %p to the stored clip duration', async (position) => {
    const db = fakeDb();
    const result = await beacon(db, { position, watchedDelta: 2, durationSec: 600 });
    expect(result.progress.maxPositionSec).toBe(120);
    expect(result.progress.completed).toBe(false);
});

test.each([undefined, 1e308])('unknown duration (%p) still caps progress to the signed Int range', async (durationSec) => {
    const db = fakeDb({ durationSec: null });
    const result = await beacon(db, { position: 1e308, watchedDelta: 2, durationSec });
    expect(result.progress.maxPositionSec).toBe(2147483647);
});

test('bounds a legacy position beyond the stored duration on its next save', async () => {
    const db = fakeDb();
    await db.mediaProgress.upsert({ create: { maxPositionSec: 2147483647, watchedSeconds: 1, completed: true } });
    const result = await beacon(db, { position: 8, watchedDelta: 1 });
    expect(result.progress.maxPositionSec).toBe(120);
    expect(result.progress.completed).toBe(true);
});
