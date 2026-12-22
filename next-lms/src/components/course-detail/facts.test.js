/**
 * @jest-environment node
 */
// The enrol card's facts come from GET /api/courses/[id], not the database.
jest.mock('@/lib/prisma', () => ({}));
jest.mock('@/lib/server/auth', () => ({}));
jest.mock('@/lib/server/enterprise-context', () => ({}));
jest.mock('@/lib/server/public-catalogue', () => ({}));
jest.mock('@/app/api/courses/[id]/route', () => ({}));
jest.mock('@/app/api/enrollments/route', () => ({}));
jest.mock('@/app/api/course-reviews/route', () => ({}));
jest.mock('@/app/api/paths/[id]/route', () => ({}));
jest.mock('@/app/api/instructors/[id]/route', () => ({}));
jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: jest.fn() }));

const { factsFromCourse } = require('./data');

describe('factsFromCourse', () => {
    it('maps cover, media flag, round approval / seats and prerequisites', () => {
        const facts = factsFromCourse({
            coverUrl: '/images/courses/customer-calls.jpg',
            mediaCourseId: 6,
            rounds: [{ id: 54, approvalMode: 'auto', seatsTaken: 2 }, { id: 55, approvalMode: 'manual', seatsTaken: '7' }],
            prerequisites: [{ id: 50, title: 'Excel' }, { id: 'x', title: 'bad' }],
        });
        expect(facts.coverUrl).toBe('/images/courses/customer-calls.jpg');
        expect(facts.isMedia).toBe(true);
        expect([...facts.rounds]).toEqual([[54, { approval: false, seatsTaken: 2 }], [55, { approval: true, seatsTaken: 7 }]]);
        expect(facts.prerequisites).toEqual([{ id: 50, title: 'Excel' }]);
    });

    it('a course without the extra fields is a plain section course', () => {
        expect(factsFromCourse({ mediaCourseId: null })).toEqual({ coverUrl: null, isMedia: false, rounds: new Map(), prerequisites: [] });
        expect(factsFromCourse(null)).toBeNull();
    });
});
