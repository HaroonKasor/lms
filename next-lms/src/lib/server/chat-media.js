// Helpers for /api/chat: provider choice, the stub provider and our own
// stored transcripts for media-player questions.
import prisma from '@/lib/prisma';
import { requireMediaCourseAccess } from '@/lib/media/access';

const MAX_TRANSCRIPT_CHARS = 12_000;
export const STUB_SLOW_MS = 3000;

/**
 * 'stub' when AI_PROVIDER=stub, or outside production when no provider key
 * is configured (so every UI state is reachable locally); otherwise 'live'
 * (the Gemini → OpenRouter → Groq chain). Production never falls back to the
 * stub by itself.
 */
export function resolveChatProvider(env = process.env) {
    const selected = String(env.AI_PROVIDER || '').trim().toLowerCase();
    if (selected === 'stub') return 'stub';
    const hasKey = Boolean(String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.OPENROUTER_API_KEY || env.GROQ_API_KEY || '').trim());
    if (!selected && !hasKey && String(env.NODE_ENV || '').toLowerCase() !== 'production') return 'stub';
    return 'live';
}

/** 65 → "01:05", 3725 → "1:02:05" (what the player turns into seek links). */
export function formatMmSs(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function cleanSegments(segments) {
    return (Array.isArray(segments) ? segments : [])
        .map((segment) => ({ start: Number(segment?.start), text: String(segment?.text || '').replace(/\s+/g, ' ').trim() }))
        .filter((segment) => Number.isFinite(segment.start) && segment.start >= 0 && segment.text);
}

/** "[mm:ss] text" lines for the prompt, capped in size. */
export function transcriptPromptText(segments) {
    let out = '';
    for (const segment of cleanSegments(segments)) {
        const line = `[${formatMmSs(segment.start)}] ${segment.text}\n`;
        if (out.length + line.length > MAX_TRANSCRIPT_CHARS) break;
        out += line;
    }
    return out.trim();
}

/**
 * Our stored transcript for a media-player question, after the same access
 * rule as the player. Returns { status, segments, lessonTitle } where status
 * is 'ok' | 'none' (no usable transcript) | 'forbidden' | 'not_found' | 'unauthorized'.
 */
export async function loadMediaTranscript({ session, mediaCourseId, mediaItemId, courseId = null }) {
    if (!session?.uid) return { status: 'unauthorized', segments: [] };
    try {
        await requireMediaCourseAccess({ session, mediaCourseId, courseId });
    } catch (error) {
        if (error?.status === 404) return { status: 'not_found', segments: [] };
        if (error?.status === 403) return { status: 'forbidden', reason: error.code, segments: [] };
        throw error;
    }
    const link = await prisma.mediaCourseItem.findFirst({
        where: { mediaCourseId, mediaItemId },
        select: { mediaItem: { select: { title: true, transcript: { select: { status: true, segments: true } } } } },
    });
    if (!link) return { status: 'not_found', segments: [] };
    const transcript = link.mediaItem?.transcript;
    const segments = transcript?.status === 'DONE' ? cleanSegments(transcript.segments) : [];
    return { status: segments.length ? 'ok' : 'none', segments, lessonTitle: link.mediaItem?.title || '' };
}

function words(text) {
    return String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1);
}

/**
 * Deterministic Thai answer for local QA. Cites up to three transcript times
 * (best keyword overlap first, then earliest) so the player's time links work.
 */
export function stubChatAnswer({ question, segments = [], lessonTitle = '' }) {
    const asked = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const clean = cleanSegments(segments);
    const title = lessonTitle ? `“${lessonTitle}”` : 'คลิปนี้';
    if (!clean.length) {
        return `คำตอบจำลอง (โหมดทดสอบ): ยังไม่มีคำบรรยายของ${title}ให้อ้างอิง จึงตอบจากหัวข้อบทเรียนเท่านั้น\n\nคำถามของคุณ: ${asked}`;
    }
    const want = new Set(words(asked));
    const ranked = clean
        .map((segment, index) => ({ ...segment, index, score: words(segment.text).filter((word) => want.has(word)).length }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, 3)
        .sort((a, b) => a.start - b.start);
    const lines = ranked.map((segment) => `- ${formatMmSs(segment.start)} ${segment.text}`);
    return `คำตอบจำลอง (โหมดทดสอบ) จาก${title}:\n${lines.join('\n')}\n\nกดเวลาเพื่อย้อนไปดูช่วงนั้นได้เลยครับ`;
}

/** Non-production QA switches inside the question: '#error' and '#slow'. */
export function stubDirective(question, env = process.env) {
    if (String(env.NODE_ENV || '').toLowerCase() === 'production') return null;
    const text = String(question || '');
    if (/#error\b/i.test(text)) return 'error';
    if (/#slow\b/i.test(text)) return 'slow';
    return null;
}
