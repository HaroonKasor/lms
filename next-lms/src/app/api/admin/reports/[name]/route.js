import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { getReport, reportQuery } from '@/lib/reports/core';

export async function GET(request, { params }) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return auth.response;
    const name = (await params).name;
    const query = reportQuery(request, name);
    if (query.error) return query.error;

    try {
        return NextResponse.json(await getReport(name, auth.session, query));
    } catch (error) {
        if (error?.code === 'REPORT_NOT_FOUND') {
            return codedError(404, 'REPORT_NOT_FOUND', 'ไม่พบรายงาน');
        }
        return codedError(500, 'REPORT_FAILED', 'ไม่สามารถสร้างรายงานได้');
    }
}
