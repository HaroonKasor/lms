import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { readJsonBody } from '@/lib/server/request-validation';
import { listAdminAuditLogs, writeAdminAudit } from '@/lib/server/admin-audit';
import { canAccessAdminAudit } from '@/lib/server/admin-audit-access';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';

export async function GET(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        if (!canAccessAdminAudit(session)) {
            return codedError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์เข้าถึงบันทึกการใช้งาน');
        }

        const organizationId = await ensureDefaultOrganization();
        const { searchParams } = new URL(request.url);
        // Same paging contract as the other admin lists (QA round 5 R5-5): integers
        // only, page 1–10000, page size 1–200 as `limit` or `pageSize`; else 400.
        const sizeRaw = searchParams.get('pageSize') ?? searchParams.get('limit');
        const sizeParam = parsePositiveInt(sizeRaw, { fallback: 50, max: 200, field: searchParams.has('pageSize') ? 'pageSize' : 'limit' });
        const pageParam = parsePositiveInt(searchParams.get('page'), { fallback: 1, max: 10000 });
        if (sizeParam.error || pageParam.error) return codedError(400, 'INVALID_PAGINATION', 'รูปแบบหน้าข้อมูลไม่ถูกต้อง', sizeParam.error || pageParam.error);
        const limit = sizeParam.value;
        const page = pageParam.value;
        const action = String(searchParams.get('action') || '');
        const entity = String(searchParams.get('entity') || '');
        const search = String(searchParams.get('search') || '');
        const fromRaw = String(searchParams.get('from') || '');
        const untilRaw = String(searchParams.get('until') || '');
        const parseDay = (value, end = false) => {
            if (!value) return null;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
            const date = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
            return Number.isNaN(date.getTime()) ? undefined : date;
        };
        const from = parseDay(fromRaw); const until = parseDay(untilRaw, true);
        if (from === undefined || until === undefined || (from && until && from > until) || (from && until && until - from > 366 * 24 * 60 * 60 * 1000)) return codedError(400, 'INVALID_DATE_RANGE', 'ช่วงวันที่ไม่ถูกต้อง');

        const result = await listAdminAuditLogs({
            organizationId,
            limit,
            page,
            action,
            entity,
            search,
            from,
            until,
        });
        return NextResponse.json({
            items: result.items,
            total: result.totalCount,
            page: result.page,
            pageSize: result.limit,
            facets: {},
            // Compatibility aliases for the existing operations screen.
            totalCount: result.totalCount,
            limit: result.limit,
        });
    } catch (err) {
        console.error('[admin/audit/GET] failed', err);
        return codedError(500, 'AUDIT_READ_FAILED', 'ไม่สามารถอ่านบันทึกการใช้งานได้');
    }
}

export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        if (!canAccessAdminAudit(session)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const organizationId = await ensureDefaultOrganization();
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        const row = await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: String(body?.action || 'MANUAL_NOTE'),
            entity: String(body?.entity || 'SYSTEM'),
            entityId: body?.entityId ?? null,
            message: String(body?.message || 'Manual admin audit note'),
            severity: String(body?.severity || 'info'),
            details: body?.details && typeof body.details === 'object' ? body.details : null,
            request: {
                path: '/api/admin/audit',
                method: 'POST',
            },
        });

        return NextResponse.json({ success: true, item: row });
    } catch (err) {
        console.error('[admin/audit/POST] failed', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
