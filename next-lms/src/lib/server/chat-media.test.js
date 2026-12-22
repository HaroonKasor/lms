/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { mediaCourseItem: { findFirst: jest.fn() } } }));
jest.mock('@/lib/media/access', () => ({ findActiveMediaEnrollment: jest.fn(), isPrivileged: jest.fn((s) => Boolean(s?.isAdmin)) }));

import prisma from '@/lib/prisma';
import { findActiveMediaEnrollment } from '@/lib/media/access';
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

test('stored transcript loading follows the player access rule', async () => {
    expect((await loadMediaTranscript({ session: null, mediaCourseId: 1, mediaItemId: 2 })).status).toBe('unauthorized');
    findActiveMediaEnrollment.mockResolvedValueOnce({ allowed: false, reason: 'LEARN_WINDOW_EXPIRED' });
    expect(await loadMediaTranscript({ session: { uid: 7 }, mediaCourseId: 1, mediaItemId: 2 })).toEqual({ status: 'forbidden', reason: 'LEARN_WINDOW_EXPIRED', segments: [] });
    prisma.mediaCourseItem.findFirst.mockResolvedValueOnce({ mediaItem: { title: 'T', transcript: { status: 'FAILED', segments: [{ start: 1, text: 'x' }] } } });
    expect((await loadMediaTranscript({ session: { uid: 1, isAdmin: true }, mediaCourseId: 1, mediaItemId: 2 })).status).toBe('none');
});
