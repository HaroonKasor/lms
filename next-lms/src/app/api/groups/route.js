import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import {
    createGroupInDb,
    deleteGroupFromDb,
    getGroupByIdFromDb,
    listGroupsFromDb,
    updateGroupInDb,
} from '@/lib/server/group-directory-db';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { onGroupStatusChange } from '@/lib/rbac/group-permissions';
import { addUserToGroup, listGroupMembers, moveUserBetweenGroups, removeUserFromGroup } from '@/lib/server/user-group-membership-db';

function errorResponse(err, fallbackMessage = 'Internal server error') {
    const status = Number(err?.status || 0);
    if (status >= 400 && status < 600) {
        return NextResponse.json({ error: { code: err?.code || 'GROUP_ERROR', message: err?.message || fallbackMessage } }, { status });
    }
    return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' } }, { status: 500 });
}

export async function GET(request) {
    try {
        const { response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const id = Number(searchParams.get('id') || 0);
        if (Number.isInteger(id) && id > 0) {
            if (searchParams.get('members') === '1') {
                const page = parsePositiveInt(searchParams.get('page'), { fallback: 1, max: 10000 });
                const pageSize = parsePositiveInt(searchParams.get('pageSize'), { fallback: 20, max: 100 });
                if (page.error || pageSize.error) return codedError(400, 'INVALID_PAGINATION', 'รูปแบบหน้าข้อมูลไม่ถูกต้อง');
                return NextResponse.json(await listGroupMembers({ groupId: id, q: searchParams.get('q'), page: page.value, pageSize: pageSize.value }));
            }
            const result = await getGroupByIdFromDb(id);
            if (!result?.group) {
                return NextResponse.json({ error: 'Group not found' }, { status: 404 });
            }
            return NextResponse.json({ group: result.group });
        }

        const { groups } = await listGroupsFromDb();
        return NextResponse.json(groups);
    } catch (err) {
        console.error('[groups/GET] failed', err);
        return errorResponse(err);
    }
}

export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        const groupId = Number(body?.groupId || 0);
        if (body?.memberId && groupId) {
            const existing = await getGroupByIdFromDb(groupId);
            if (!existing.group) return codedError(404, 'GROUP_NOT_FOUND', 'ไม่พบกลุ่ม');
            // The member must be a real user of this organization that can still
            // sign in (QA round 4 R4-8): unknown → 404, trashed/purged/closed → 409.
            const memberId = Number(body.memberId);
            if (!Number.isSafeInteger(memberId) || memberId <= 0) return codedError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้', 'memberId');
            const memberOrganizationId = await ensureDefaultOrganization();
            const member = await prisma.user.findFirst({
                where: { id: memberId, organization_users: { some: { organization_id: memberOrganizationId } } },
                select: { id: true, status: true, deletedAt: true, purgedAt: true },
            });
            if (!member) return codedError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้', 'memberId');
            if (member.deletedAt || member.purgedAt || member.status === 'closed') return codedError(409, 'USER_NOT_AVAILABLE', 'บัญชีนี้อยู่ในถังขยะหรือปิดแล้ว เพิ่มเข้ากลุ่มไม่ได้', 'memberId');
            await addUserToGroup({ groupCode: existing.group.code, userId: memberId, actor: session });
            const organizationId = await ensureDefaultOrganization();
            await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'ADD_MEMBER', entity: 'GROUP', entityId: groupId, message: 'Added group member', severity: 'info', request: { path: '/api/groups', method: 'POST' } });
            return NextResponse.json({ success: true });
        }
        const group = await createGroupInDb(body || {});
        const organizationId = await ensureDefaultOrganization();
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'CREATE',
            entity: 'GROUP',
            entityId: group?.id ?? null,
            message: 'Created access group',
            severity: 'info',
            details: {
                groupCode: group?.code || '',
                groupName: group?.name || '',
            },
            request: { path: '/api/groups', method: 'POST' },
        });
        return NextResponse.json({ success: true, group });
    } catch (err) {
        if (Number(err?.status || 0) < 500) {
            return errorResponse(err);
        }
        console.error('[groups/POST] failed', err);
        return errorResponse(err);
    }
}

export async function PUT(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return invalidBodyResponse;

        const id = Number(searchParams.get('id') || body?.id || 0);
        if (body?.moveMemberId && body?.fromGroupId && id) {
            const [from, to] = await Promise.all([getGroupByIdFromDb(body.fromGroupId), getGroupByIdFromDb(id)]);
            if (!from.group || !to.group) return codedError(404, 'GROUP_NOT_FOUND', 'ไม่พบกลุ่ม');
            await moveUserBetweenGroups({ fromGroupCode: from.group.code, toGroupCode: to.group.code, userId: Number(body.moveMemberId), actor: session });
            await writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'MOVE_MEMBER', entity: 'GROUP', entityId: id, message: 'Moved group member', severity: 'info', request: { path: '/api/groups', method: 'PUT' } });
            return NextResponse.json({ success: true });
        }
        const before = await getGroupByIdFromDb(id).catch(() => null);
        const group = await updateGroupInDb(id, body || {});
        // RBAC (phase 1c): deactivating a permission-carrying group ends its members' sessions.
        if (typeof before?.group?.isActive === 'boolean' && typeof group?.isActive === 'boolean') {
            await onGroupStatusChange({ groupId: id, wasActive: before.group.isActive, isActive: group.isActive });
        }
        const organizationId = await ensureDefaultOrganization();
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'UPDATE',
            entity: 'GROUP',
            entityId: group?.id ?? id,
            message: 'Updated access group',
            severity: 'info',
            details: {
                groupCode: group?.code || '',
                groupName: group?.name || '',
            },
            request: { path: '/api/groups', method: 'PUT' },
        });
        return NextResponse.json({ success: true, group });
    } catch (err) {
        if (Number(err?.status || 0) < 500) {
            return errorResponse(err);
        }
        console.error('[groups/PUT] failed', err);
        return errorResponse(err);
    }
}

export async function DELETE(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const id = Number(searchParams.get('id') || 0);
        const memberId = Number(searchParams.get('memberId') || 0);
        const existing = await getGroupByIdFromDb(id).catch(() => null);
        if (memberId) {
            if (!existing?.group) return codedError(404, 'GROUP_NOT_FOUND', 'ไม่พบกลุ่ม');
            await removeUserFromGroup({ groupCode: existing.group.code, userId: memberId, actor: session });
            await writeAdminAudit({ organizationId: await ensureDefaultOrganization(), actorUserId: session.uid, action: 'REMOVE_MEMBER', entity: 'GROUP', entityId: id, message: 'Removed group member', severity: 'warning', request: { path: '/api/groups', method: 'DELETE' } });
            return NextResponse.json({ success: true });
        }
        await deleteGroupFromDb(id);
        const organizationId = await ensureDefaultOrganization();
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'DELETE',
            entity: 'GROUP',
            entityId: id,
            message: 'Deleted access group',
            severity: 'warning',
            details: {
                groupCode: existing?.group?.code || '',
                groupName: existing?.group?.name || '',
            },
            request: { path: '/api/groups', method: 'DELETE' },
        });
        return NextResponse.json({ success: true });
    } catch (err) {
        if (Number(err?.status || 0) < 500) {
            return errorResponse(err);
        }
        console.error('[groups/DELETE] failed', err);
        return errorResponse(err);
    }
}
