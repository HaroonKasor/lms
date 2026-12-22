import { NextResponse } from 'next/server';
import { isBodyTooLarge, payloadTooLargeResponse, readJsonCapped } from '@/lib/server/request-validation';
import { codedError } from '@/lib/server/api-errors';
import { importAdminContext } from '@/lib/user-import/access';
import { confirmImport, ImportError } from '@/lib/user-import/service';

export async function POST(request, { params }) {
    try {
        const checked = await importAdminContext(request, 'confirm');
        if (checked.response) return checked.response;
        const { importId } = await params;
        let body = {};
        try {
            body = await readJsonCapped(request);
        } catch (error) {
            if (isBodyTooLarge(error)) return payloadTooLargeResponse();
            body = {};
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return codedError(400, 'INVALID_JSON', 'คำขอต้องเป็น JSON object');
        }
        if (body.sendInvitations !== undefined && typeof body.sendInvitations !== 'boolean') {
            return codedError(400, 'INVALID_JSON', 'sendInvitations ต้องเป็น boolean', 'sendInvitations');
        }
        const summary = await confirmImport(
            importId,
            checked.session.uid,
            request,
            body.sendInvitations === undefined ? true : body.sendInvitations,
            checked.session, // RBAC membership guard actor (phase 1c)
        );
        return NextResponse.json(summary);
    } catch (error) {
        if (error instanceof ImportError) {
            const response = codedError(error.status, error.code, error.message);
            if (error.code === 'ALREADY_IMPORTED') {
                return NextResponse.json({ error: { code: error.code, message: error.message }, summary: error.details.summary }, { status: 409 });
            }
            return response;
        }
        console.error('[admin/users/import/confirm] failed', error);
        return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดภายในระบบ');
    }
}
