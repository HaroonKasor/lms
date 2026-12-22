import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization, listUserRoleCodes, mapRoleCodesToSessionRole } from '@/lib/server/enterprise-context';
import { effectivePermissionsView } from '@/lib/rbac/group-permissions';
import { pathId, rbacJsonError } from '@/lib/rbac/http';

/**
 * GET /api/users/:id/permissions: the user's effective permissions per module
 * (read/write scope) and where each comes from (built-in baseline or group),
 * for the user detail page (rbac.md §7.3). Admin only, like the user list.
 */
export async function GET(request, { params }) {
    try {
        const { response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const id = pathId((await params).id);
        const user = id ? await prisma.user.findUnique({ where: { id }, select: { id: true, deletedAt: true, purgedAt: true } }) : null;
        if (!user || user.deletedAt || user.purgedAt) return rbacJsonError(Object.assign(new Error('ไม่พบผู้ใช้'), { status: 404, code: 'USER_NOT_FOUND' }));
        const organizationId = await ensureDefaultOrganization();
        const role = mapRoleCodesToSessionRole(await listUserRoleCodes(id, organizationId));
        return NextResponse.json(await effectivePermissionsView({ userId: id, organizationId, role }));
    } catch (error) {
        return rbacJsonError(error);
    }
}
