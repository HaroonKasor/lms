/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    mediaCourse: { findUnique: jest.fn() },
    mediaProgress: { findMany: jest.fn() },
    enrollment: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

const player = () => GET(new Request('http://localhost/api/media-courses/3/player'), { params: Promise.resolve({ id: '3' }) });
const instructor = { uid: 7, role: 'instructor', isAdmin: false };
const course = {
    id: 3, createdById: 8, learningStart: null, learningEnd: null, title: 'Media', seekPolicy: 'FREE',
    items: [{ id: 1, sortOrder: 1, mediaItem: { id: 2, type: 'YOUTUBE', youtubeId: 'example1234', transcript: { status: 'DONE', segments: [{ text: 'lesson', start: 0 }] } } }],
};

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: instructor, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValue(course);
    prisma.mediaProgress.findMany.mockResolvedValue([]);
    prisma.enrollment.findFirst.mockResolvedValue(null);
});

test('an unrelated instructor cannot load the player or the transcript', async () => {
    const response = await player();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
    expect(prisma.mediaProgress.findMany).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.findUnique.mock.calls.some(([query]) => query.select.items)).toBe(false);
});

test.each([
    [instructor, { createdById: 7 }],
    [{ ...instructor, isAdmin: true }, {}],
    [{ uid: 7, role: 'learner', isAdmin: false }, {}],
])('authorized caller %o can load the player', async (session, patch) => {
    requireSession.mockResolvedValue({ session, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, ...patch });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 1, courseId: 5, status: 'in_progress' });
    const response = await player();
    expect(response.status).toBe(200);
    expect((await response.json()).items[0].mediaItem.youtubeId).toBe('example1234');
});

test('an unenrolled learner receives 403', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner' }, response: null });
    expect((await player()).status).toBe(403);
});

test('the instructor owner receives 200 outside the media course window', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, createdById: 7, learningEnd: new Date('2000-01-01') });
    const response = await player();
    expect(response.status).toBe(200);
    expect((await response.json()).items[0].mediaItem.youtubeId).toBe('example1234');
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});

test('an enrolled learner receives 403 outside the media course window', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner' }, response: null });
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, learningEnd: new Date('2000-01-01') });
    prisma.enrollment.findFirst.mockResolvedValue({ id: 1, courseId: 5, status: 'in_progress' });
    const response = await player();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('NOT_AVAILABLE');
    expect(prisma.mediaProgress.findMany).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.findUnique.mock.calls.some(([query]) => query.select.items)).toBe(false);
});

test('a missing media course is 404 before content or enrolment is queried', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValueOnce(null);
    const response = await player();
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('NOT_FOUND');
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    expect(prisma.mediaCourse.findUnique).toHaveBeenCalledTimes(1);
});

test('the payload query and response omit ownership, storage and transcript diagnostics', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, createdById: 7, items: [{
        ...course.items[0], mediaItem: { ...course.items[0].mediaItem, createdById: 7, filePath: 'private-file', transcript: { ...course.items[0].mediaItem.transcript, lastError: 'provider failure', editedById: 7 } },
    }] });
    const response = await player();
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(JSON.stringify(payload)).not.toMatch(/filePath|createdById|editedById|lastError|private-file|provider failure/);
    const select = prisma.mediaCourse.findUnique.mock.calls.at(-1)[0].select;
    expect(select.items).toBeDefined();
    expect(JSON.stringify(select)).not.toMatch(/filePath|createdById|editedById|lastError/);
});
