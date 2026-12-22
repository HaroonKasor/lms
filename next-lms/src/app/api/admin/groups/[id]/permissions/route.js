import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { assertMainAdmin, readGroupPermissions, saveGroupPermissions } from '@/lib/rbac/group-permissions';
import { pathId, rbacJsonError } from '@/lib/rbac/http';

/** GET /api/admin/groups/:id/permissions: grants, unknownGrants, version (main admin only). */
export async function GET(request, { params }) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        assertMainAdmin(session);
        const id = pathId((await params).id);
        if (!id) return rbacJsonError(Object.assign(new Error('ไม่พบกลุ่ม'), { status: 404, code: 'GROUP_NOT_FOUND' }));
        return NextResponse.json(await readGroupPermissions(id));
    } catch (error) {
        return rbacJsonError(error);
    }
}

/**
 * PUT /api/admin/groups/:id/permissions { version, permissions }: full-state
 * save (absent modules = off), 409 STALE_VERSION on a concurrent edit,
 * 409 GROUP_PERMISSIONS_LOCKED for the ADMINISTRATOR group. Lowering ends the
 * members' sessions; the response says so (sessionsRevoked) and flags system
 * groups (wideImpact) for the UI confirm.
 */
export async function PUT(request, { params }) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        assertMainAdmin(session);
        const id = pathId((await params).id);
        if (!id) return rbacJsonError(Object.assign(new Error('ไม่พบกลุ่ม'), { status: 404, code: 'GROUP_NOT_FOUND' }));
        const parsed = await readJsonBody(request, { maxBytes: 32 * 1024 });
        if (parsed.response) return parsed.response;
        return NextResponse.json(await saveGroupPermissions({ session, groupId: id, body: parsed.data }));
    } catch (error) {
        return rbacJsonError(error);
    }
}
