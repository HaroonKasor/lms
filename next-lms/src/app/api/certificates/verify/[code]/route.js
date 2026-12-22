import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { isValidCertificateVerifyCode } from '@/lib/certificates/verification-code';
import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';

function error(code, message, status) {
    return NextResponse.json({ error: { code, message } }, { status });
}

/** Verifies one public certificate without exposing account or enrollment data. */
export async function GET(request, { params }) {
    const { code: rawCode } = await params;
    const code = String(rawCode || '').trim();
    if (!isValidCertificateVerifyCode(code)) {
        return error('NOT_FOUND', 'Certificate not found.', 404);
    }

    const limit = takeRateLimitToken({
        key: `certificate-verify:${getRequestIp(request)}`,
        windowMs: 10 * 60 * 1000,
        maxAttempts: 30,
    });
    if (!limit.allowed) {
        return NextResponse.json(
            { error: { code: 'RATE_LIMITED', message: 'Too many verification attempts.' } },
            { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
        );
    }

    try {
        const certificate = await prisma.certificate.findUnique({
            where: { verifyCode: code },
            select: {
                recipientName: true,
                issuedAt: true,
                status: true,
                revokedReason: true,
                learningPathId: true,
                learningPath: { select: { title: true } },
                enrollment: { select: { courses: { select: { title: true, estimatedMinutes: true } } } },
            },
        });
        if (!certificate) return error('NOT_FOUND', 'Certificate not found.', 404);

        const isPath = Boolean(certificate.learningPathId);
        const minutes = isPath ? null : certificate.enrollment?.courses?.estimatedMinutes;
        return NextResponse.json({
            // Any revoked certificate shows no holder (PM decision, QA round 2 F14).
            holderName: certificate.status === 'issued' ? certificate.recipientName : null,
            title: isPath ? certificate.learningPath?.title || '' : certificate.enrollment?.courses?.title || '',
            issuedAt: certificate.issuedAt,
            hours: Number.isInteger(minutes) ? Number(minutes) / 60 : null,
            status: certificate.status === 'issued' ? 'valid' : 'revoked',
            type: isPath ? 'path' : 'course',
        });
    } catch {
        return error('INTERNAL_ERROR', 'Certificate verification is temporarily unavailable.', 500);
    }
}
