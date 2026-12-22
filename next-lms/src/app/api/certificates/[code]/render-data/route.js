import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { getCertificateRenderData, escapeHtml } from '@/lib/certificates/pdf-renderer';
import { canAccessCertificate, isHeldByQuestionnaire } from '@/lib/certificates/access';
import { codedError } from '@/lib/server/api-errors';
import prisma from '@/lib/prisma';

const MAX_CODE_LENGTH = 128;

export async function GET(request, { params }) {
    const { session, response } = await requireSession(request);
    if (response) return response;
    const code = String((await params).code || '');
    if (!code || code.length > MAX_CODE_LENGTH) return codedError(404, 'NOT_FOUND', 'ไม่พบใบประกาศนี้');
    try {
        const cert = await prisma.certificate.findUnique({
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
        if (!cert) return codedError(404, 'NOT_FOUND', 'ไม่พบใบประกาศนี้');
        if (!await canAccessCertificate(session, cert)) return codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์ดูใบประกาศนี้');
        if (isHeldByQuestionnaire(cert)) return codedError(409, 'QUESTIONNAIRE_REQUIRED', 'กรุณาตอบแบบสอบถามหลังเรียนก่อนดูใบประกาศ');
        const data = await getCertificateRenderData(cert.id);
        if (!data) return codedError(409, 'CERTIFICATE_UNAVAILABLE', 'ใบประกาศนี้ไม่พร้อมให้แสดง');
        return NextResponse.json({ recipient: escapeHtml(data.recipient), course: escapeHtml(data.course), issuedAt: data.issuedAt, date: escapeHtml(data.date), hours: data.hours, verifyUrl: data.verifyUrl, code: escapeHtml(code) });
    } catch {
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
