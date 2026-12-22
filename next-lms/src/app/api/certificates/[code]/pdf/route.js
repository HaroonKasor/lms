import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { renderCertificatePdf } from '@/lib/certificates/pdf-renderer';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { canAccessCertificate, isHeldByQuestionnaire } from '@/lib/certificates/access';
import { codedError } from '@/lib/server/api-errors';

const MAX_CODE_LENGTH = 128;

async function findCertificate(code) {
    return prisma.certificate.findUnique({
        where: { verifyCode: code },
        select: {
            id: true,
            status: true,
            userId: true,
            learningPathId: true,
            enrollment: {
                select: {
                    userId: true,
                    questionnaireResponses: { select: { questionnaireId: true } },
                    courses: {
                        select: {
                            createdById: true,
                            course_instructors: { select: { userId: true } },
                            questionnaire: { select: { id: true, enabled: true, requiredForCertificate: true, deletedAt: true } },
                        },
                    },
                },
            },
        },
    });
}

export async function GET(request, { params }) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const code = String((await params).code || '');
    if (!code || code.length > MAX_CODE_LENGTH) return codedError(404, 'NOT_FOUND', 'ไม่พบใบประกาศนี้');
    let cert;
    try {
        cert = await findCertificate(code);
    } catch {
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
    if (!cert) return codedError(404, 'NOT_FOUND', 'ไม่พบใบประกาศนี้');
    if (!await canAccessCertificate(session, cert)) return codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์ดาวน์โหลดใบประกาศนี้');
    if (cert.status !== 'issued') return codedError(409, 'CERTIFICATE_UNAVAILABLE', 'ใบประกาศนี้ไม่พร้อมให้ดาวน์โหลด');
    if (isHeldByQuestionnaire(cert)) return codedError(409, 'QUESTIONNAIRE_REQUIRED', 'กรุณาตอบแบบสอบถามหลังเรียนก่อนดาวน์โหลดใบประกาศ');
    const rate = takeRateLimitToken({ key: `certificate-pdf:${session.uid}`, windowMs: 600000, maxAttempts: 10 });
    if (!rate.allowed) return codedError(429, 'RATE_LIMITED', 'ดาวน์โหลดบ่อยเกินไป กรุณาลองใหม่ภายหลัง', null, { 'Retry-After': String(rate.retryAfterSeconds) });
    try {
        const pdf = await renderCertificatePdf(cert.id);
        return new NextResponse(pdf, {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `attachment; filename="certificate-${code.replace(/[^A-Za-z0-9_-]/g, '')}.pdf"`,
                'Cache-Control': 'private, max-age=3600',
            },
        });
    } catch {
        return codedError(503, 'PDF_UNAVAILABLE', 'ยังสร้างไฟล์ PDF ไม่ได้ในขณะนี้ กรุณาใช้หน้าพิมพ์แทน');
    }
}
