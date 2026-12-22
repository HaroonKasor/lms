import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getRequestIp } from '@/lib/server/auth';
import { hashPiiValue } from '@/lib/server/pii';
import { hasMailConfig, sendContactFormEmail } from '@/lib/server/mailer';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { readJsonBody } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';

const TOPICS = [{ id: 'general', label: 'สอบถามข้อมูลทั่วไป' }, { id: 'organization', label: 'สนใจใช้งานระบบในองค์กร' }, { id: 'technical', label: 'ปัญหาทางเทคนิค' }, { id: 'certificate', label: 'ใบประกาศนียบัตร' }, { id: 'pdpa', label: 'ขอลบข้อมูลส่วนบุคคล (PDPA)' }];
const topicIds = new Set(TOPICS.map((item) => item.id));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function GET(request) {
    const selected = String(new URL(request.url).searchParams.get('topic') || '').trim();
    return NextResponse.json({ topics: TOPICS.map((topic) => ({ ...topic, selected: topic.id === selected })) });
}

export async function POST(request) {
    const ip = getRequestIp(request);
    const rate = takeRateLimitToken({ key: `contact:${ip}`, windowMs: 10 * 60 * 1000, maxAttempts: 5 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    const { data, response } = await readJsonBody(request);
    if (response) return response.status === 413 ? response : codedError(400, 'INVALID_JSON', 'Invalid JSON body.');
    if (!data || Array.isArray(data) || typeof data !== 'object') return codedError(400, 'INVALID_JSON', 'JSON body must be an object.');
    if (data.topic !== undefined && typeof data.topic !== 'string') return codedError(400, 'INVALID_TOPIC', 'Choose a contact topic.', 'topic');
    if (data.name !== undefined && typeof data.name !== 'string') return codedError(400, 'INVALID_NAME', 'Name must be 1 to 100 characters.', 'name');
    if (data.fullName !== undefined && typeof data.fullName !== 'string') return codedError(400, 'INVALID_NAME', 'Name must be 1 to 100 characters.', 'name');
    if (data.email !== undefined && typeof data.email !== 'string') return codedError(400, 'INVALID_EMAIL', 'Enter a valid email address.', 'email');
    if (data.message !== undefined && typeof data.message !== 'string') return codedError(400, 'INVALID_MESSAGE', 'Message must be 5 to 5,000 characters.', 'message');
    const topic = String(data.topic || 'general').trim(); const name = String(data.name || data.fullName || '').trim();
    const email = String(data.email || '').trim().toLowerCase(); const subject = String(data.subject || '').trim(); const message = String(data.message || '').trim();
    if (!topicIds.has(topic)) return codedError(400, 'INVALID_TOPIC', 'Choose a contact topic.', 'topic');
    if (!name || name.length > 100) return codedError(400, 'INVALID_NAME', 'Name must be 1 to 100 characters.', 'name');
    // Name and subject reach mail headers: no CR/LF or other control characters (QA round 2 F21).
    if (/[\u0000-\u001f\u007f]/.test(name)) return codedError(400, 'INVALID_NAME', 'ชื่อต้องไม่มีการขึ้นบรรทัดใหม่หรืออักขระควบคุม', 'name');
    if (/[\u0000-\u001f\u007f]/.test(subject)) return codedError(400, 'INVALID_SUBJECT', 'หัวข้อต้องไม่มีการขึ้นบรรทัดใหม่หรืออักขระควบคุม', 'subject');
    if (!email || email.length > 255 || !emailPattern.test(email)) return codedError(400, 'INVALID_EMAIL', 'Enter a valid email address.', 'email');
    if (subject.length > 200) return codedError(400, 'INVALID_SUBJECT', 'Subject must be at most 200 characters.', 'subject');
    if (message.length < 5 || message.length > 5000) return codedError(400, 'INVALID_MESSAGE', 'Message must be 5 to 5,000 characters.', 'message');
    await prisma.contactMessage.create({ data: { topic, name, email, subject: subject || null, message, ipHash: hashPiiValue(ip) } });
    const to = String(process.env.CONTACT_FORM_TO || '').trim();
    if (to && hasMailConfig()) sendContactFormEmail({ to, fullName: name, email, subject: subject || TOPICS.find((item) => item.id === topic)?.label || topic, message }).catch(() => console.error('[contact] mail delivery failed'));
    return NextResponse.json({ success: true, message: 'รับข้อความเรียบร้อยแล้ว' });
}
