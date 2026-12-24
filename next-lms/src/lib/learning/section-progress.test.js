/** @jest-environment node */
// Legacy section progress rules (QA round 2 F1 follow-up).
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { $queryRaw: jest.fn(), $executeRaw: jest.fn(), $transaction: jest.fn() } }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));
jest.mock('@/lib/server/quiz-completion', () => ({ applyQuizResult: jest.fn() }));

import prisma from '@/lib/prisma';
import {
    applySectionBeacon,
    DOCUMENT_MIN_DWELL_SEC,
    evaluateSectionBeacon,
    knownDurationSec,
    sectionKind,
} from './section-progress';

const DURATION = 600;
const at = (seconds) => new Date(Date.UTC(2026, 10, 14, 10, 0, 0) + seconds * 1000);

/** Runs beacons through the pure rule, carrying state like the DB row would. */
function run(kind, beacons, { knownDuration = DURATION, book = null } = {}) {
    let state = { watchedSeconds: 0, trackedPositionSec: 0, trackedDurationSec: null, lastBeaconAt: null, completed: false };
    let last = null;
    for (const { t, ...input } of beacons) {
        last = evaluateSectionBeacon({ kind, state, input, knownDuration, now: at(t), book });
        state = { watchedSeconds: last.watchedSeconds, trackedPositionSec: last.trackedPositionSec, trackedDurationSec: last.trackedDurationSec, lastBeaconAt: at(t), completed: last.completed };
    }
    return last;
}

describe('sectionKind and duration come from server data only', () => {
    test.each([
        [{ sectionType: 'quiz', asset: { assetType: 'video' } }, 'quiz'],
        [{ sectionType: 'lesson', asset: { assetType: 'video', metadataJson: { provider: 'youtube' } } }, 'timed'],
        [{ sectionType: 'lesson', asset: { assetType: 'audio' } }, 'timed'],
        [{ sectionType: 'lesson', asset: { assetType: 'document' } }, 'document'],
        [{ sectionType: 'lesson', asset: null }, 'document'],
        [{ sectionType: 'lesson', asset: { assetType: 'scorm' } }, 'xapi'],
        [{ sectionType: 'lesson', asset: { assetType: 'html', metadataJson: { type: 'tincan' } } }, 'xapi'],
    ])('%j → %s', (section, kind) => expect(sectionKind(section)).toBe(kind));

    test('knownDurationSec reads only the asset metadata, within bounds', () => {
        expect(knownDurationSec({ metadataJson: { durationSec: 1344 } })).toBe(1344);
        expect(knownDurationSec({ metadataJson: { durationSec: 0 } })).toBeNull();
        expect(knownDurationSec({ metadataJson: { durationSec: 999999 } })).toBeNull();
        expect(knownDurationSec(null)).toBeNull();
    });
});

describe('timed sections (YouTube / video)', () => {
    test('an inflated single claim does not complete: credit is capped by the server clock', () => {
        const result = run('timed', [{ t: 0, watchedDelta: 3600, positionSec: DURATION, durationSec: DURATION, ended: true }]);
        expect(result.credit).toBeLessThanOrEqual(20);
        expect(result.completed).toBe(false);
        expect(result.progressPercent).toBeLessThan(100);
    });

    test('rapid beacons each claiming 15 s are credited only the real elapsed time', () => {
        const beacons = Array.from({ length: 60 }, (_, i) => ({ t: i, watchedDelta: 15, ended: true }));
        const result = run('timed', beacons);
        expect(result.watchedSeconds).toBeLessThan(20 + 59 * 4 + 1);
        expect(result.completed).toBe(false);
    });

    test('paced beacons complete once 80 % of the length is really credited', () => {
        const beacons = [];
        for (let t = 0; t <= 540; t += 15) beacons.push({ t, watchedDelta: 15 });
        const atSeventyPercent = run('timed', beacons.filter((b) => b.t <= 405));
        expect(atSeventyPercent.completed).toBe(false);
        const done = run('timed', beacons);
        expect(done.watchedSeconds).toBeGreaterThanOrEqual(DURATION * 0.8);
        expect(done.completed).toBe(true);
        expect(done.progressPercent).toBe(100);
    });

    test('a player that reports a position must also reach 95 %', () => {
        const stuck = [];
        for (let t = 0; t <= 585; t += 15) stuck.push({ t, watchedDelta: 15, positionSec: Math.min(t, 300) });
        expect(run('timed', stuck).completed).toBe(false);
        const real = [];
        for (let t = 0; t <= 585; t += 15) real.push({ t, watchedDelta: 15, positionSec: t });
        expect(run('timed', real).completed).toBe(true);
    });

    test('N6: credit never exceeds the wall clock, and the position cannot jump ahead of it', () => {
        const result = run('timed', [{ t: 0, watchedDelta: 15 }, { t: 3, watchedDelta: 15, positionSec: 600, ended: true }]);
        expect(result.watchedSeconds).toBe(3);
        expect(result.trackedPositionSec).toBe(3);
        expect(result.completed).toBe(false);
    });

    test('without a known length, the first plausible client length is locked and tiny lengths are ignored', () => {
        const tiny = run('timed', [{ t: 0, watchedDelta: 15, durationSec: 5 }, { t: 15, watchedDelta: 15, durationSec: 5, ended: true }], { knownDuration: null });
        expect(tiny.trackedDurationSec).toBeNull();
        expect(tiny.completed).toBe(false);
        const locked = run('timed', [{ t: 0, watchedDelta: 10, durationSec: 300 }, { t: 15, watchedDelta: 15, durationSec: 40 }], { knownDuration: null });
        expect(locked.trackedDurationSec).toBe(300);
    });

    test('a completed section stays completed', () => {
        const state = { watchedSeconds: 500, trackedPositionSec: 600, trackedDurationSec: 600, lastBeaconAt: at(0), completed: true };
        expect(evaluateSectionBeacon({ kind: 'timed', state, input: { watchedDelta: 0 }, knownDuration: 600, now: at(5) }).completed).toBe(true);
    });
});

describe('document / file sections', () => {
    test(`complete after ${DOCUMENT_MIN_DWELL_SEC} s of credited time, not on one inflated claim`, () => {
        expect(run('document', [{ t: 0, watchedDelta: 600 }], { knownDuration: null }).completed).toBe(false);
        const paced = run('document', [{ t: 0, watchedDelta: 15 }, { t: 15, watchedDelta: 15 }, { t: 30, watchedDelta: 15 }], { knownDuration: null });
        expect(paced.watchedSeconds).toBeGreaterThanOrEqual(DOCUMENT_MIN_DWELL_SEC);
        expect(paced.completed).toBe(true);
    });
});

describe('QA round 4 R4-1: package- and book-bound sections', () => {
    test('a package binding wins over any asset or section type', () => {
        expect(sectionKind({ sectionType: 'lesson', lessonPackageId: 6n, asset: { assetType: 'video' } })).toBe('package');
        expect(sectionKind({ sectionType: 'lesson', lessonPackageId: 6n, asset: null })).toBe('package');
        expect(sectionKind({ sectionType: 'lesson', bookId: 3n, asset: null })).toBe('book');
    });
    test('a book needs page-paced time AND the last page; 30 s of dwell is not enough', () => {
        const beacons = Array.from({ length: 9 }, (_, i) => ({ t: i * 15, watchedDelta: 15 }));
        const paced = (book) => run('book', beacons, { knownDuration: null, book });
        // 120 s credited, 20 pages need 200 s.
        expect(run('book', beacons, { knownDuration: null }).completed).toBe(false);
        expect(paced({ pageCount: 20, lastPageReached: true }).completed).toBe(false);
        expect(paced({ pageCount: 10, lastPageReached: false }).completed).toBe(false);
        expect(paced({ pageCount: 10, lastPageReached: true }).completed).toBe(true);
    });
});

test.each([
    { sectionType: 'lesson', bookId: 8n, lessonPackageId: null },
    { sectionType: 'lesson', bookId: null, lessonPackageId: null },
])('the first beacon rejects a stale binding %p under the section lock', async (binding) => {
    const tx = { $queryRaw: jest.fn(async () => []), learningProgress: { create: jest.fn() } };
    prisma.$queryRaw.mockResolvedValueOnce([]);
    prisma.$transaction.mockImplementationOnce((work) => work(tx));

    await expect(applySectionBeacon({
        enrollment: { id: 21n, courseId: 46n }, section: { id: 11n, ...binding },
        kind: binding.bookId ? 'book' : 'document', input: { watchedDelta: 15 },
    })).rejects.toMatchObject({ code: 'PROGRESS_BUSY' });
    const [sql, ...values] = tx.$queryRaw.mock.calls[0];
    expect(sql.join('?')).toMatch(/lesson_package_id <=> \?.*book_id <=> \? FOR UPDATE/);
    expect(values).toEqual([11n, 46n, 'lesson', binding.lessonPackageId, binding.bookId]);
    expect(tx.learningProgress.create).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
});

test('the first beacon inserts progress through the transaction that holds the unchanged section binding', async () => {
    const tx = { $queryRaw: jest.fn(async () => [{ id: 11 }]), learningProgress: { create: jest.fn() } };
    prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 43, status: 'in_progress', lastBeaconAt: null }]);
    prisma.$transaction.mockImplementationOnce((work) => work(tx));
    prisma.$executeRaw.mockResolvedValueOnce(1);

    await expect(applySectionBeacon({
        enrollment: { id: 21, courseId: 46 }, section: { id: 11, sectionType: 'lesson', bookId: 8 },
        kind: 'book', input: { watchedDelta: 15 },
    })).resolves.toMatchObject({ credit: 0, completed: false });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.learningProgress.create.mock.invocationCallOrder[0]);
    expect(tx.learningProgress.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ enrollmentId: 21, sectionId: 11 }),
    }));
});
