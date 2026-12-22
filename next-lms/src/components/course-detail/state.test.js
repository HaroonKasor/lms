import { defaultRoundId, learnHref, nextRound, normaliseEnrollmentStatus, resolveCta, roundAvailability, seatsLeft } from './state';
import { enrolFailure, cancelFailure, reviewFailure } from './errors';
import { thaiDate, thaiRange, plainText } from './format';

const NOW = '2026-11-13T05:00:00.000Z';
const day = (offset) => new Date(Date.parse(NOW) + offset * 86400000).toISOString();

const round = (over = {}) => ({
    id: 1,
    name: 'รอบที่ 1',
    startAt: day(3),
    endAt: day(30),
    registrationStart: day(-10),
    registrationEnd: day(10),
    maxLearners: null,
    seatsTaken: 0,
    approval: false,
    ...over,
});

describe('normaliseEnrollmentStatus', () => {
    it.each([
        ['pending', 'pending'], ['PENDING', 'pending'],
        ['enrolled', 'active'], ['in_progress', 'active'], ['APPROVED', 'active'], ['LEARNING', 'active'],
        ['completed', 'completed'], ['COMPLETED', 'completed'],
        ['cancelled', 'inactive'], ['CANCELLED', 'inactive'], ['rejected', 'inactive'], ['dropped', 'inactive'], ['FAILED', 'inactive'],
        ['suspended', 'suspended'], ['SUSPENDED', 'suspended'], ['weird', 'suspended'],
        ['', null], [null, null],
    ])('%p → %p', (raw, expected) => {
        expect(normaliseEnrollmentStatus(raw)).toBe(expected);
    });

    it('SUSPENDED (or an unknown status) never offers enrol or learn', () => {
        const rounds = [{ id: 1, name: 'รุ่น 1', registrationStart: null, registrationEnd: null, maxLearners: null, seatsTaken: 0, startAt: null, endAt: null }];
        for (const status of ['SUSPENDED', 'something-new']) {
            expect(resolveCta({ rounds, enrollment: { status, cohortId: 1 }, selectedRoundId: 1, now: NOW })).toEqual({ kind: 'suspended', round: rounds[0] });
        }
    });
});

describe('resolveCta — #13 player-entry branches', () => {
    const rounds = [round()];
    test('enrolled before the learning window opens: notStarted with the start date', () => {
        const cta = resolveCta({ rounds, enrollment: { status: 'LEARNING', cohortId: 1, learningStartAt: day(3), learningEndAt: day(30) }, now: NOW });
        expect(cta).toEqual({ kind: 'notStarted', round: rounds[0], startsAt: day(3) });
    });
    test('window already open: enrolled', () => {
        expect(resolveCta({ rounds, enrollment: { status: 'LEARNING', cohortId: 1, learningStartAt: day(-1), learningEndAt: day(30) }, now: NOW }).kind).toBe('enrolled');
    });
    test('open round + missing prerequisites: prerequisite with the courses to finish', () => {
        const missing = [{ id: 46, title: 'Excel พื้นฐาน' }];
        expect(resolveCta({ rounds, selectedRoundId: 1, now: NOW, missingPrerequisites: missing })).toMatchObject({ kind: 'prerequisite', missing });
        expect(resolveCta({ rounds: [round({ approval: true })], selectedRoundId: 1, now: NOW, missingPrerequisites: missing }).kind).toBe('prerequisite');
    });
    test('prerequisites unknown (null) or met ([]): the normal enrol button, the server still checks', () => {
        expect(resolveCta({ rounds, selectedRoundId: 1, now: NOW, missingPrerequisites: null }).kind).toBe('enrol');
        expect(resolveCta({ rounds, selectedRoundId: 1, now: NOW, missingPrerequisites: [] }).kind).toBe('enrol');
    });
    test('a closed round stays closed even with missing prerequisites; an own enrolment wins', () => {
        const missing = [{ id: 46, title: 'Excel' }];
        expect(resolveCta({ rounds: [round({ registrationEnd: day(-1) })], selectedRoundId: 1, now: NOW, missingPrerequisites: missing }).kind).toBe('closed');
        expect(resolveCta({ rounds, enrollment: { status: 'COMPLETED', cohortId: 1 }, now: NOW, missingPrerequisites: missing }).kind).toBe('completed');
    });
});

describe('roundAvailability (docs/specs/design-gaps.md §2)', () => {
    it('treats a null cap as unlimited, not as zero seats', () => {
        expect(roundAvailability(round({ maxLearners: null, seatsTaken: 500 }), NOW)).toBe('open');
    });
    it('is full when reserved seats reach the cap', () => {
        expect(roundAvailability(round({ maxLearners: 2, seatsTaken: 2 }), NOW)).toBe('full');
        expect(roundAvailability(round({ maxLearners: 2, seatsTaken: 1 }), NOW)).toBe('open');
        expect(seatsLeft(round({ maxLearners: 100, seatsTaken: 76 }))).toBe(24);
        expect(seatsLeft(round({ maxLearners: null }))).toBeNull();
    });
    it('is notOpen before registration starts and closed after it ends', () => {
        expect(roundAvailability(round({ registrationStart: day(2) }), NOW)).toBe('notOpen');
        expect(roundAvailability(round({ registrationEnd: day(-1) }), NOW)).toBe('closed');
    });
    it('is always open when both registration dates are null', () => {
        expect(roundAvailability(round({ registrationStart: null, registrationEnd: null }), NOW)).toBe('open');
    });
});

describe('resolveCta — every B1.3 card state', () => {
    const rounds = [round()];

    it('B1.3 open → enrol', () => {
        expect(resolveCta({ rounds, selectedRoundId: 1, now: NOW }).kind).toBe('enrol');
    });
    it('B1.3a approval round → request', () => {
        expect(resolveCta({ rounds: [round({ approval: true })], selectedRoundId: 1, now: NOW }).kind).toBe('request');
    });
    it('B1.3b pending enrolment → pending, with the request date', () => {
        const cta = resolveCta({ rounds, enrollment: { status: 'PENDING', cohortId: 1, enrolledAt: day(-1) }, selectedRoundId: 1, now: NOW });
        expect(cta.kind).toBe('pending');
        expect(cta.sentAt).toBe(day(-1));
    });
    it('B1.3c full round → full, with the next round', () => {
        const next = round({ id: 2, registrationStart: day(20), registrationEnd: day(27) });
        const cta = resolveCta({ rounds: [round({ maxLearners: 100, seatsTaken: 100 }), next], selectedRoundId: 1, now: NOW });
        expect(cta.kind).toBe('full');
        expect(cta.next.id).toBe(2);
    });
    it('B1.3d closed registration → closed', () => {
        expect(resolveCta({ rounds: [round({ registrationEnd: day(-1) })], selectedRoundId: 1, now: NOW }).kind).toBe('closed');
    });
    it('B1.3e active enrolment → enrolled', () => {
        expect(resolveCta({ rounds, enrollment: { status: 'LEARNING', cohortId: 1, learningEndAt: day(20) }, now: NOW }).kind).toBe('enrolled');
        expect(resolveCta({ rounds, enrollment: { status: 'enrolled', cohortId: 1, learningEndAt: null }, now: NOW }).kind).toBe('enrolled');
    });
    it('B1.3f registration not open yet → notOpen', () => {
        expect(resolveCta({ rounds: [round({ registrationStart: day(18), registrationEnd: day(25) })], selectedRoundId: 1, now: NOW }).kind).toBe('notOpen');
    });
    it('B1.3g active enrolment past its learning end → expired', () => {
        const cta = resolveCta({ rounds, enrollment: { status: 'in_progress', cohortId: 1, learningEndAt: day(-13) }, now: NOW });
        expect(cta.kind).toBe('expired');
        expect(cta.endedAt).toBe(day(-13));
    });
    it('completed enrolment → completed (B5.3)', () => {
        expect(resolveCta({ rounds, enrollment: { status: 'COMPLETED', cohortId: 1 }, now: NOW }).kind).toBe('completed');
    });
    it('a cancelled or rejected enrolment falls back to the round state', () => {
        expect(resolveCta({ rounds, enrollment: { status: 'CANCELLED', cohortId: 1, learningEndAt: day(-5) }, selectedRoundId: 1, now: NOW }).kind).toBe('enrol');
        expect(resolveCta({ rounds, enrollment: { status: 'rejected', cohortId: 1 }, selectedRoundId: 1, now: NOW }).kind).toBe('enrol');
    });
    it('no public round → noRound', () => {
        expect(resolveCta({ rounds: [], selectedRoundId: null, now: NOW }).kind).toBe('noRound');
    });
});

describe('defaultRoundId / nextRound', () => {
    it('prefers the learner round, then an open one, then the next to open', () => {
        const a = round({ id: 1, registrationEnd: day(-1) });
        const b = round({ id: 2 });
        const c = round({ id: 3, registrationStart: day(5) });
        expect(defaultRoundId([a, b, c], { status: 'enrolled', cohortId: 3 }, NOW)).toBe(3);
        expect(defaultRoundId([a, b, c], null, NOW)).toBe(2);
        expect(defaultRoundId([a, c], null, NOW)).toBe(3);
        expect(defaultRoundId([a], { status: 'cancelled', cohortId: 1 }, NOW)).toBe(1);
        expect(nextRound([a, b, c], 1, NOW).id).toBe(3);
    });
});

describe('learnHref', () => {
    it('sends media courses to the player and others to the legacy learn page', () => {
        expect(learnHref({ id: 54, isMedia: true })).toBe('/courses/54/play');
        expect(learnHref({ id: 50, isMedia: false })).toBe('/courses/50/learn');
    });
});

describe('coded errors → Thai text (backend sends one English sentence)', () => {
    it('maps enrolment codes and flips the card where the server says so', () => {
        expect(enrolFailure({ status: 409, error: { code: 'ROUND_FULL', message: 'Enrollment is not available.' } })).toEqual(expect.objectContaining({ kind: 'full', message: expect.stringContaining('เต็ม') }));
        expect(enrolFailure({ status: 409, error: { code: 'REGISTRATION_CLOSED' } }).kind).toBe('closed');
        expect(enrolFailure({ status: 409, error: { code: 'ALREADY_ENROLLED' } }).refresh).toBe(true);
        expect(enrolFailure({ status: 400, error: { code: 'GROUP_RESTRICTED' } }).message).toContain('กลุ่ม');
        expect(enrolFailure({ status: 400, error: { code: 'USER_INACTIVE' } }).message).toContain('ระงับ');
        expect(enrolFailure({ status: 400, error: { code: 'COURSE_INACTIVE' } }).message).toContain('ปิด');
        expect(enrolFailure({ status: 400, error: { code: 'ROUND_INACTIVE' } }).message).toContain('ปิด');
        expect(enrolFailure({ status: 401, error: { code: 'UNAUTHORIZED' } }).relogin).toBe(true);
    });
    it('lists missing prerequisites by name', () => {
        const failure = enrolFailure({ status: 400, error: { code: 'PREREQUISITES_MISSING' }, data: { missingCourses: [{ title: 'Excel พื้นฐาน' }, { name: 'PDPA' }] } });
        expect(failure.message).toBe('ต้องเรียนคอร์สนี้ให้จบก่อน: Excel พื้นฐาน, PDPA');
    });
    it('keeps an unknown backend message (rule §6)', () => {
        expect(enrolFailure({ status: 400, error: { code: 'SOMETHING_NEW', message: 'ข้อความจากระบบ' } }).message).toBe('ข้อความจากระบบ');
    });
    it('cancel and review failures read differently for 401 / 403 / 404', () => {
        expect(cancelFailure({ status: 401 }).relogin).toBe(true);
        expect(cancelFailure({ status: 403 }).message).not.toBe(cancelFailure({ status: 404 }).message);
        expect(reviewFailure({ status: 403, error: { code: 'NOT_ELIGIBLE' } })).toContain('เรียนจบ');
        expect(reviewFailure({ status: 409, error: { code: 'ALREADY_REVIEWED' } })).toContain('รีวิวคอร์สนี้แล้ว');
    });
});

describe('Thai dates (Bangkok, พ.ศ.)', () => {
    it('formats dates and ranges in the Bangkok calendar', () => {
        expect(thaiDate('2026-11-27T20:41:47.000Z')).toBe('28 พ.ย. 2569');
        expect(thaiRange('2026-11-10T03:00:00Z', '2026-11-30T03:00:00Z')).toBe('10–30 พ.ย. 2569');
        expect(thaiRange('2026-11-28T03:00:00Z', '2026-12-03T03:00:00Z')).toBe('28 พ.ย. – 3 ธ.ค. 2569');
        expect(thaiRange('2026-12-28T03:00:00Z', '2027-01-03T03:00:00Z')).toBe('28 ธ.ค. 2569 – 3 ม.ค. 2570');
        expect(thaiDate(null)).toBe('');
        expect(thaiDate('not a date')).toBe('');
    });
    it('plainText strips markup for meta tags', () => {
        expect(plainText('<b>หนา</b> **ตัว** [ลิงก์](http://x)')).toBe('หนา ตัว ลิงก์');
    });
});
