import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { assertMainAdmin, catalogueView } from '@/lib/rbac/group-permissions';
import { rbacJsonError } from '@/lib/rbac/http';

/** GET /api/admin/rbac/modules: the module catalogue for the group matrix (main admin only). */
export async function GET(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        assertMainAdmin(session);
        return NextResponse.json(catalogueView());
    } catch (error) {
        return rbacJsonError(error);
    }
}
