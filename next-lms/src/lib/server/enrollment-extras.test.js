/** @jest-environment node */
import { enrollmentExtras, loadCompletedMediaItems, ENROLLMENT_EXTRA_COURSE_SELECT, ENROLLMENT_EXTRA_SELECT } from './enrollment-extras';

const mediaEnrollment = {
    userId: 7n,
    cohorts: { id: 3n, name: 'รอบ 1/2569' },
    courses: { coverImagePath: '/images/courses/c.png', level: 'beginner', estimatedMinutes: 40, mediaCourseId: 5n, mediaCourse: { items: [{ mediaItemId: 1n }, { mediaItemId: 2n }, { mediaItemId: 3n }] } },
};

test('media enrolments report completed clips out of the current clip list', async () => {
    const db = { mediaProgress: { findMany: jest.fn(async () => [
        { userId: 7n, mediaCourseId: 5n, mediaItemId: 1n },
        { userId: 7n, mediaCourseId: 5n, mediaItemId: 3n },
        { userId: 7n, mediaCourseId: 5n, mediaItemId: 99n }, // removed from the course since
    ]) } };
    const done = await loadCompletedMediaItems(db, [mediaEnrollment]);
    expect(db.mediaProgress.findMany).toHaveBeenCalledWith({
        where: { completed: true, OR: [{ userId: 7n, mediaCourseId: 5n }] },
        select: { userId: true, mediaCourseId: true, mediaItemId: true },
    });
    expect(enrollmentExtras(mediaEnrollment, done)).toEqual({
        roundName: 'รอบ 1/2569', coverUrl: '/images/courses/c.png', mediaCourseId: 5, level: 'beginner', estimatedMinutes: 40, media: { clipsDone: 2, clipsTotal: 3 },
    });
});

test('section courses have no media block and need no progress query', async () => {
    const db = { mediaProgress: { findMany: jest.fn() } };
    const sectionEnrollment = { userId: 7n, cohorts: null, courses: { coverImagePath: null, level: 'all', estimatedMinutes: null, mediaCourseId: null } };
    const done = await loadCompletedMediaItems(db, [sectionEnrollment]);
    expect(db.mediaProgress.findMany).not.toHaveBeenCalled();
    expect(enrollmentExtras(sectionEnrollment, done)).toEqual({ roundName: null, coverUrl: null, mediaCourseId: null, level: 'all', estimatedMinutes: null, media: null });
});

test('another learner progress never counts', async () => {
    const db = { mediaProgress: { findMany: jest.fn(async () => [{ userId: 8n, mediaCourseId: 5n, mediaItemId: 1n }]) } };
    const done = await loadCompletedMediaItems(db, [mediaEnrollment]);
    expect(enrollmentExtras(mediaEnrollment, done).media).toEqual({ clipsDone: 0, clipsTotal: 3 });
});

test('the select additions name no user or secret fields', () => {
    expect(JSON.stringify({ ENROLLMENT_EXTRA_COURSE_SELECT, ENROLLMENT_EXTRA_SELECT })).not.toMatch(/user|password|hash|token|email/i);
});
