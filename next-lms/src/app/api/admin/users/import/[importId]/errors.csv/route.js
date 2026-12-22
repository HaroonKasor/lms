import { NextResponse } from 'next/server';
import { codedError } from '@/lib/server/api-errors';
import { importAdminContext } from '@/lib/user-import/access';
import { getErrorCsv, ImportError } from '@/lib/user-import/service';

export async function GET(request, { params }) {
    try {
        const checked = await importAdminContext(request, 'errors');
        if (checked.response) return checked.response;
        const { importId } = await params;
        return new NextResponse(getErrorCsv(importId, checked.session.uid), {
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'attachment; filename="user-import-errors.csv"',
                'Cache-Control': 'no-store',
            },
        });
    } catch (error) {
        if (error instanceof ImportError) return codedError(error.status, error.code, error.message);
        console.error('[admin/users/import/errors] failed', error);
        return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดภายในระบบ');
    }
}
