/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {
    mediaCourse: { findUnique: jest.fn() },
    enrollment: { findFirst: jest.fn() },
    mediaCourseItem: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));

import prisma from '@/lib/prisma';
import { formatMmSs, loadMediaTranscript, resolveChatProvider, stubChatAnswer, stubDirective, transcriptPromptText } from './chat-media';

test.each([
    [{ AI_PROVIDER: 'stub', NODE_ENV: 'production' }, 'stub'],
    [{ NODE_ENV: 'development' }, 'stub'],
    [{ NODE_ENV: 'production' }, 'live'],
    [{ NODE_ENV: 'development', GEMINI_API_KEY: 'k' }, 'live'],
    [{ NODE_ENV: 'development', AI_PROVIDER: 'gemini' }, 'live'],
])('provider for %o is %s', (env, expected) => {
    expect(resolveChatProvider(env)).toBe(expected);
});

test('mm:ss formatting matches the player time links', () => {
    expect(formatMmSs(5)).toBe('00:05');
    expect(formatMmSs(65)).toBe('01:05');
    expect(formatMmSs(3725)).toBe('1:02:05');
    expect(formatMmSs(-3)).toBe('00:00');
});

test('prompt transcript lines carry times and are capped', () => {
    const text = transcriptPromptText([{ start: 65, text: 'ก' }, { start: 'x', text: 'ข' }, { start: 70, text: '' }]);
    expect(text).toBe('[01:05] ก');
    const long = transcriptPromptText(Array.from({ length: 2000 }, (_, i) => ({ start: i, text: 'ข้อความยาวพอสมควรสำหรับทดสอบ' })));
    expect(long.length).toBeLessThanOrEqual(12_000);
});

test('stub answers are deterministic and cite the best-matching times in order', () => {
    const segments = [{ start: 5, text: 'เปิดเรื่อง' }, { start: 65, text: 'สบตาผู้ฟัง' }, { start: 130, text: 'สรุปท้าย' }, { start: 200, text: 'ถามตอบ' }];
    const a = stubChatAnswer({ question: 'สบตาผู้ฟัง', segments, lessonTitle: 'การนำเสนอ' });
    expect(a).toBe(stubChatAnswer({ question: 'สบตาผู้ฟัง', segments, lessonTitle: 'การนำเสนอ' }));
    expect(a).toMatch(/01:05 สบตาผู้ฟัง/);
    expect(a.indexOf('00:05')).toBeLessThan(a.indexOf('01:05'));
});

test('#error / #slow only outside production', () => {
    expect(stubDirective('x #error', { NODE_ENV: 'development' })).toBe('error');
    expect(stubDirective('x #slow', { NODE_ENV: 'test' })).toBe('slow');
    expect(stubDirective('x #error', { NODE_ENV: 'production' })).toBeNull();
});

describe('stored transcript loading follows the player access rule', () => {
    const learner = { uid: 7, role: 'learner' };
    const instructor = { uid: 8, role: 'instructor' };
    const course = { id: 1, createdById: 8, learningStart: null, learningEnd: null };
    const enrollment = { id: 3, userId: 7, courseId: 5, status: 'in_progress' };
    const load = (session) => loadMediaTranscript({ session, mediaCourseId: 1, mediaItemId: 2, courseId: 5 });

    beforeEach(() => {
        jest.clearAllMocks();
        prisma.mediaCourse.findUnique.mockResolvedValue(course);
        prisma.enrollment.findFirst.mockResolvedValue(enrollment);
        prisma.mediaCourseItem.findFirst.mockResolvedValue({
            mediaItem: { title: 'T', transcript: { status: 'DONE', segments: [{ start: 1, text: 'lesson' }] } },
        });
    });

    test('anonymous callers must sign in', async () => {
        expect(await load(null)).toEqual({ status: 'unauthorized', segments: [] });
        expect(prisma.mediaCourse.findUnique).not.toHaveBeenCalled();
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('an unrelated instructor cannot read the transcript', async () => {
        prisma.enrollment.findFirst.mockResolvedValue(null);
        expect(await load({ ...instructor, uid: 9 })).toEqual({ status: 'forbidden', reason: 'FORBIDDEN', segments: [] });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test.each([instructor, { uid: 1, isAdmin: true }, learner])('authorized caller %o can read a linked transcript', async (session) => {
        expect(await load(session)).toEqual({ status: 'ok', segments: [{ start: 1, text: 'lesson' }], lessonTitle: 'T' });
        expect(prisma.mediaCourseItem.findFirst).toHaveBeenCalledWith({
            where: { mediaCourseId: 1, mediaItemId: 2 },
            select: { mediaItem: { select: { title: true, transcript: { select: { status: true, segments: true } } } } },
        });
        if (session === learner) {
            expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
                where: expect.objectContaining({ userId: 7, courses: { mediaCourseId: 1, id: 5 } }),
            }));
        }
    });

    test('an unenrolled learner cannot read the transcript', async () => {
        prisma.enrollment.findFirst.mockResolvedValue(null);
        expect(await load(learner)).toEqual({ status: 'forbidden', reason: 'FORBIDDEN', segments: [] });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('a learner past the enrollment window cannot read the transcript', async () => {
        prisma.enrollment.findFirst.mockResolvedValue({ ...enrollment, learningEndAt: new Date('2000-01-01') });
        expect(await load(learner)).toEqual({ status: 'forbidden', reason: 'LEARN_WINDOW_EXPIRED', segments: [] });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('a learner cannot read transcripts outside the media course window', async () => {
        prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, learningEnd: new Date('2000-01-01') });
        expect(await load(learner)).toEqual({ status: 'forbidden', reason: 'NOT_AVAILABLE', segments: [] });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('the instructor owner can read transcripts outside the media course window', async () => {
        prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, learningEnd: new Date('2000-01-01') });
        expect(await load(instructor)).toEqual({ status: 'ok', segments: [{ start: 1, text: 'lesson' }], lessonTitle: 'T' });
        expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    });

    test('a missing media course is not found before the transcript is queried', async () => {
        prisma.mediaCourse.findUnique.mockResolvedValue(null);
        expect(await load(learner)).toEqual({ status: 'not_found', segments: [] });
        expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('an item outside the requested course is not found', async () => {
        prisma.mediaCourseItem.findFirst.mockResolvedValue(null);
        expect(await load(learner)).toEqual({ status: 'not_found', segments: [] });
    });

    test('an authorized caller gets no segments when extraction failed', async () => {
        prisma.mediaCourseItem.findFirst.mockResolvedValue({ mediaItem: { title: 'T', transcript: { status: 'FAILED', segments: [{ start: 1, text: 'x' }] } } });
        expect((await load({ uid: 1, isAdmin: true })).status).toBe('none');
    });

    test('an unexpected authorization failure propagates', async () => {
        prisma.mediaCourse.findUnique.mockRejectedValueOnce(new Error('database unavailable'));
        await expect(load(learner)).rejects.toThrow('database unavailable');
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });
});
