/** @jest-environment node */

jest.mock('youtube-transcript', () => ({ YoutubeTranscript: { fetchTranscript: jest.fn(async () => { throw new Error('should not be called'); }) } }));
jest.mock('@google/generative-ai', () => {
    const sendMessage = jest.fn(async () => ({ response: { text: () => 'คำตอบจริงจากโมเดล' } }));
    globalThis.__sendMessage = sendMessage;
    return { GoogleGenerativeAI: jest.fn(() => ({ getGenerativeModel: () => ({ startChat: () => ({ sendMessage }) }) })) };
});
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { mediaCourseItem: { findFirst: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({
    requireSession: jest.fn(async () => {
        const { NextResponse } = await import('next/server');
        return globalThis.__chatSession ? { session: globalThis.__chatSession, response: null } : { session: null, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }),
    getRequestIp: jest.fn(() => '127.0.0.1'),
}));
jest.mock('@/lib/server/chat-logs', () => ({ createStructuredChatLog: jest.fn() }));
jest.mock('@/lib/server/chat-feedback', () => ({ buildPromptTuningHints: jest.fn(async () => '') }));
jest.mock('@/lib/server/my-learning-summary', () => ({ buildMyLearningSummary: jest.fn() }));
jest.mock('@/lib/server/my-learning-summary-audit', () => ({ logMyLearningSummaryAccess: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/chat-kb', () => ({ retrieveKnowledgeContext: jest.fn(async () => []), buildKnowledgePromptBlock: jest.fn(() => '') }));
jest.mock('@/lib/server/chat-safety', () => ({
    evaluateRateLimit: jest.fn(() => ({ allowed: true, resetInMs: 0 })),
    evaluateSpam: jest.fn(() => ({ blocked: false })),
    detectPromptInjection: jest.fn(() => ({ matched: false })),
    buildSafetyReply: jest.fn((kind) => `safety:${kind}`),
}));
jest.mock('@/lib/media/access', () => ({ requireMediaCourseAccess: jest.fn(async () => undefined) }));

import prisma from '@/lib/prisma';
import { evaluateRateLimit } from '@/lib/server/chat-safety';
import { requireMediaCourseAccess } from '@/lib/media/access';
import { POST } from './route';

const SEGMENTS = [
    { start: 5, end: 12, text: 'เริ่มต้นด้วยการเตรียมสไลด์ให้กระชับ' },
    { start: 65, end: 80, text: 'สบตาผู้ฟังและพูดช้าลงเมื่อถึงประเด็นสำคัญ' },
    { start: 130, end: 150, text: 'ปิดท้ายด้วยการสรุปสามประเด็น' },
];
const ask = (content, extra = {}) => POST(new Request('http://localhost/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content }], context: { lessonTitle: 'การนำเสนอ' }, ...extra }),
}));
const ENV = { ...process.env };

beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...ENV, NODE_ENV: 'test', AI_PROVIDER: 'stub' };
    delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY; delete process.env.OPENROUTER_API_KEY; delete process.env.GROQ_API_KEY;
    globalThis.__chatSession = { uid: 7, role: 'learner', isAdmin: false };
    prisma.mediaCourseItem.findFirst.mockResolvedValue({ mediaItem: { title: 'การนำเสนอ', transcript: { status: 'DONE', segments: SEGMENTS } } });
});
afterAll(() => { process.env = ENV; });

describe('stub provider', () => {
    test('answers deterministically from OUR transcript, citing mm:ss times', async () => {
        const first = await (await ask('สบตาผู้ฟังอย่างไร', { mediaCourseId: 6, mediaItemId: 6 })).json();
        const second = await (await ask('สบตาผู้ฟังอย่างไร', { mediaCourseId: 6, mediaItemId: 6 })).json();
        expect(first.content).toBe(second.content);
        expect(first.meta.provider).toBe('stub');
        expect(first.content).toMatch(/01:05 สบตาผู้ฟัง/);
        expect(first.content).toMatch(/00:05|02:10/);
        expect(requireMediaCourseAccess).toHaveBeenCalledWith({ session: globalThis.__chatSession, mediaCourseId: 6, courseId: null });
        expect(prisma.mediaCourseItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { mediaCourseId: 6, mediaItemId: 6 } }));
    });

    test('media ids may also come inside context', async () => {
        const body = await (await POST(new Request('http://localhost/api/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'สรุป' }], context: { mediaCourseId: 6, mediaItemId: 6 } }) }))).json();
        expect(body.content).toMatch(/00:05/);
    });

    test('without a transcript it still answers, saying so', async () => {
        const body = await (await ask('อธิบายหน่อย')).json();
        expect(body.content).toMatch(/คำตอบจำลอง/);
        expect(body.content).toMatch(/อธิบายหน่อย/);
    });

    test('#error simulates a provider failure (503)', async () => {
        const response = await ask('ช่วยด้วย #error');
        expect(response.status).toBe(503);
    });

    test('#slow simulates a delay', async () => {
        jest.useFakeTimers();
        let settled = false;
        const pending = ask('#slow สรุป').then((response) => { settled = true; return response; });
        await jest.advanceTimersByTimeAsync(2000);
        expect(settled).toBe(false);
        await jest.advanceTimersByTimeAsync(1500);
        expect((await pending).status).toBe(200);
        jest.useRealTimers();
    });

    test('#error / #slow do nothing in production', async () => {
        process.env.NODE_ENV = 'production';
        const response = await ask('ช่วยด้วย #error');
        expect(response.status).toBe(200);
    });
});

describe('order and access', () => {
    test('rate limit answers 429 with Retry-After before the provider-configured check', async () => {
        process.env.AI_PROVIDER = 'gemini'; // live, but no key configured
        evaluateRateLimit.mockReturnValueOnce({ allowed: false, resetInMs: 41_500 });
        const limited = await ask('สวัสดี');
        expect(limited.status).toBe(429);
        expect(limited.headers.get('Retry-After')).toBe('42');
        const unconfigured = await ask('สวัสดี');
        expect(unconfigured.status).toBe(503);
    });

    test('a rate-limited media question touches no transcript', async () => {
        evaluateRateLimit.mockReturnValueOnce({ allowed: false, resetInMs: 1000 });
        await ask('x', { mediaCourseId: 6, mediaItemId: 6 });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
        expect(requireMediaCourseAccess).not.toHaveBeenCalled();
    });

    test('media questions need the player access rule', async () => {
        requireMediaCourseAccess.mockRejectedValueOnce(Object.assign(new Error('การลงทะเบียนยังรอการอนุมัติ'), { code: 'PENDING_APPROVAL', status: 403 }));
        const forbidden = await ask('x', { mediaCourseId: 6, mediaItemId: 6, courseId: 54 });
        expect(forbidden.status).toBe(403);
        expect(await forbidden.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
        expect(requireMediaCourseAccess).toHaveBeenCalledWith({ session: globalThis.__chatSession, mediaCourseId: 6, courseId: 54 });
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();

        requireMediaCourseAccess.mockClear();
        globalThis.__chatSession = null;
        expect((await ask('x', { mediaCourseId: 6, mediaItemId: 6 })).status).toBe(401);
        expect(requireMediaCourseAccess).not.toHaveBeenCalled();
        expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
    });

    test('an item outside the media course is 404; bad or half ids are 400', async () => {
        prisma.mediaCourseItem.findFirst.mockResolvedValueOnce(null);
        expect((await ask('x', { mediaCourseId: 6, mediaItemId: 99 })).status).toBe(404);
        expect((await ask('x', { mediaCourseId: 6 })).status).toBe(400);
        expect((await ask('x', { mediaCourseId: 'abc', mediaItemId: 1 })).status).toBe(400);
    });

    test('a non-numeric courseId in an unrelated chat context is ignored', async () => {
        const response = await POST(new Request('http://localhost/api/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], context: { courseId: 'abc' } }) }));
        expect(response.status).toBe(200);
    });
});

describe('live provider', () => {
    test('our stored transcript (with [mm:ss] lines) goes into the prompt, no YouTube fetch', async () => {
        process.env.AI_PROVIDER = 'gemini';
        process.env.GEMINI_API_KEY = 'test-key-not-real';
        const body = await (await ask('สรุปคลิปนี้', { mediaCourseId: 6, mediaItemId: 6, context: { lessonTitle: 'x', youtubeUrl: 'M7lc1UVf-VE', useVideoTranscript: true } })).json();
        expect(body.content).toBe('คำตอบจริงจากโมเดล');
        const prompt = globalThis.__sendMessage.mock.calls[0][0];
        expect(prompt).toContain('[01:05] สบตาผู้ฟังและพูดช้าลงเมื่อถึงประเด็นสำคัญ');
        const { YoutubeTranscript } = jest.requireMock('youtube-transcript');
        expect(YoutubeTranscript.fetchTranscript).not.toHaveBeenCalled();
    });
});
