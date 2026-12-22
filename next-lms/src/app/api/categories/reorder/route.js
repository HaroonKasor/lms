import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { setCategorySortOrder } from '@/lib/server/category-detail-db';

/**
 * PUT /api/categories/reorder { ids: number[] } — the given categories take
 * sortOrder 1..n in that order (4b item 5). All ids must be this
 * organization's categories, without duplicates.
 */
export async function PUT(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const { data: body, response: invalid } = await readJsonBody(request);
        if (invalid) return invalid;
        const ids = body.ids;
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
            return codedError(400, 'INVALID_IDS', 'ต้องระบุรหัสหมวดหมู่ที่ไม่ซ้ำกัน 1–1000 รายการ', 'ids');
        }
        const organizationId = await ensureDefaultOrganization();
        const found = await prisma.category.count({ where: { organization_id: organizationId, id: { in: ids } } });
        if (found !== ids.length) return codedError(404, 'CATEGORY_NOT_FOUND', 'ไม่พบหมวดหมู่บางรายการ', 'ids');
        await prisma.$transaction(async (tx) => {
            for (const [index, id] of ids.entries()) await setCategorySortOrder(tx, { organizationId, categoryId: id, sortOrder: index + 1 });
        });
        await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'REORDER', entity: 'CATEGORY', entityId: null, message: 'Reordered categories', details: { count: ids.length } }).catch(() => null);
        return NextResponse.json({ success: true, order: ids });
    } catch (err) {
        console.error('[categories/reorder] failed', err instanceof Error ? err.message : 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
