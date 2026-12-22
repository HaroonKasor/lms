/**
 * @jest-environment node
 */
import { pickMyPath, weeklyFromApi } from './home';

describe('weeklyFromApi (GET /api/me/learning-time?days=7)', () => {
    const body = {
        timezone: 'Asia/Bangkok',
        source: 'media_playback',
        days: [
            { date: '2026-11-08', seconds: 0, minutes: 0 },
            { date: '2026-11-09', seconds: 1500, minutes: 25 },
            { date: '2026-11-10', seconds: 0, minutes: 0 },
            { date: '2026-11-11', seconds: 2400, minutes: 40 },
            { date: '2026-11-12', seconds: 0, minutes: 0 },
            { date: '2026-11-13', seconds: 0, minutes: 0 },
            { date: '2026-11-14', seconds: 725, minutes: 12 },
        ],
        totalSeconds: 4625,
        totalMinutes: 77,
    };

    it('maps the API days to the card: Thai weekday labels, today last', () => {
        const weekly = weeklyFromApi(body);
        expect(weekly.days.map((day) => day.label)).toEqual(['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']);
        expect(weekly.days.map((day) => day.minutes)).toEqual([0, 25, 0, 40, 0, 0, 12]);
        expect(weekly.days.at(-1)).toMatchObject({ key: '2026-11-14', today: true });
        expect(weekly).toMatchObject({ totalMinutes: 77, averageMinutes: 11, todayMinutes: 12 });
    });

    it('a real all-zero week stays zero (no invented numbers)', () => {
        const zero = weeklyFromApi({ days: body.days.map((day) => ({ ...day, seconds: 0, minutes: 0 })), totalSeconds: 0 });
        expect(zero).toMatchObject({ totalMinutes: 0, averageMinutes: 0, todayMinutes: 0 });
    });

    it('an unusable body → null (the card shows its empty state)', () => {
        expect(weeklyFromApi(null)).toBeNull();
        expect(weeklyFromApi({ days: [{ date: 'x' }] })).toBeNull();
    });
});

describe('pickMyPath (GET /api/me/paths)', () => {
    const path = (id, assignmentStatus, assignedAt, extra = {}) => ({
        id, title: `เส้นทาง ${id}`, pathStatus: 'published', assignmentStatus, assignedAt, hasCertificate: true, certificate: null,
        courses: [{ id: 2, title: 'สอง', order: 2 }, { id: 1, title: 'หนึ่ง', order: 1 }],
        ...extra,
    });

    it('in progress first, then assigned, then completed; newest first; published only', () => {
        const picked = pickMyPath([
            path(1, 'completed', '2026-11-12'),
            path(2, 'assigned', '2026-11-13'),
            path(3, 'in_progress', '2026-11-01'),
            path(4, 'in_progress', '2026-11-10', { pathStatus: 'draft' }),
        ]);
        expect(picked.path.id).toBe(3);
        expect(picked.path.courses.map((c) => c.id)).toEqual([1, 2]);
    });

    it('carries the issued certificate; nothing to pick → null', () => {
        expect(pickMyPath([path(1, 'completed', null, { certificate: { status: 'issued', verifyCode: 'cert_x' } })]).certificateIssued).toBe(true);
        expect(pickMyPath([path(1, 'cancelled', null)])).toBeNull();
        expect(pickMyPath(undefined)).toBeNull();
    });
});
