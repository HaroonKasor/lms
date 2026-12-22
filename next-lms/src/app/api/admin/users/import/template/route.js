import { NextResponse } from 'next/server';
import { importAdminOnlyContext } from '@/lib/user-import/access';
import { templateCsv } from '@/lib/user-import/service';

export async function GET(request) {
    const checked = await importAdminOnlyContext(request);
    if (checked.response) return checked.response;
    return new NextResponse(templateCsv(), {
        status: 200,
        headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="user-import-template.csv"',
            'Cache-Control': 'no-store',
        },
    });
}
