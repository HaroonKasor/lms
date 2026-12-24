import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hasMailConfig } from '@/lib/server/mailer';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';

export const dynamic = 'force-dynamic';

function noStoreJson(payload, status = 200) {
    return NextResponse.json(payload, {
        status,
        headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
    });
}

export async function GET(request) {
    const details = request && new URL(request.url).searchParams.get('details') === '1';
    if (details) {
        let response;
        try {
            ({ response } = await requireSession(request, { requireAdmin: true }));
        } catch {
            return codedError(503, 'SERVICE_UNAVAILABLE', 'ไม่สามารถตรวจสอบสิทธิ์ได้ในขณะนี้', undefined, { 'Cache-Control': 'no-store' });
        }
        if (response) {
            return response.status === 401
                ? codedError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ', undefined, { 'Cache-Control': 'no-store' })
                : codedError(403, 'FORBIDDEN', 'คุณไม่มีสิทธิ์เข้าถึงข้อมูลนี้', undefined, { 'Cache-Control': 'no-store' });
        }
    }
    const startedAt = Date.now();
    const responsePayload = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        checks: {
            database: {
                ok: false,
                latencyMs: null,
                error: null,
            },
        },
    };

    try {
        const dbStartedAt = Date.now();
        await prisma.$queryRaw`SELECT 1`;
        responsePayload.checks.database.ok = true;
        responsePayload.checks.database.latencyMs = Date.now() - dbStartedAt;
    } catch {
        responsePayload.status = 'degraded';
        responsePayload.checks.database.ok = false;
        // Never echo the driver message: it can contain the DB host or user name.
        responsePayload.checks.database.error = 'Database check failed';
    }

    responsePayload.totalLatencyMs = Date.now() - startedAt;
    if (details) {
        responsePayload.checks.mail = { configured: hasMailConfig() };
        const configured = String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim();
        try {
            const url = new URL(configured);
            responsePayload.checks.appUrl = ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
        } catch {
            responsePayload.checks.appUrl = null;
        }
    }
    const payload = details ? responsePayload : {
        status: responsePayload.status,
        checks: {
            database: {
                ok: responsePayload.checks.database.ok,
                ...(responsePayload.checks.database.error ? { error: responsePayload.checks.database.error } : {}),
            },
        },
    };
    return noStoreJson(payload, responsePayload.status === 'ok' ? 200 : 503);
}

