import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { renderCertificatePdfFromData, certificateVerifyUrl, formatThaiBuddhistDate } from '@/lib/certificates/pdf-renderer';
import { codedError } from '@/lib/server/api-errors';

export async function POST(request, { params }) {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const rawId = String((await params)?.id || '');
    if (!/^\d{1,15}$/.test(rawId)) return codedError(404, 'NOT_FOUND', 'Template not found.');
    const id = Number(rawId);
    const template = await prisma.certificateTemplate.findUnique({ where: { id } });
    if (!template) return codedError(404, 'NOT_FOUND', 'Template not found.');
    const verifyUrl = certificateVerifyUrl('PREVIEW-CERTIFICATE');
    if (!verifyUrl) return codedError(503, 'PDF_UNAVAILABLE', 'APP_URL is required for PDF preview.');
    try {
        const pdf = await renderCertificatePdfFromData({ template, recipient: 'สมชาย ใจดี', course: 'หลักสูตรตัวอย่าง GoSkillUp', issuedAt: new Date().toISOString(), date: formatThaiBuddhistDate(new Date()), hours: 3, certificateNumber: 'PREVIEW-CERTIFICATE', verifyUrl });
        return new NextResponse(pdf, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
    } catch { return codedError(503, 'PDF_UNAVAILABLE', 'PDF rendering is unavailable.'); }
}
