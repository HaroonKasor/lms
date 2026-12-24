import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { csv, exportAllowed, getReport, isReportName, MAX_EXPORT, reportExportColumns, reportQuery } from '@/lib/reports/core';
import { writeAdminAudit } from '@/lib/server/admin-audit';

function reportNotFound() {
    return codedError(404, 'REPORT_NOT_FOUND', 'ไม่พบรายงาน');
}

export async function GET(request, { params }) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return auth.response;
    const { session } = auth;
    const { name } = await params;
    if (!isReportName(name)) return reportNotFound();
    const format = new URL(request.url).searchParams.get('format');
    if (format !== 'csv') return codedError(400, 'EXPORT_FORMAT_UNSUPPORTED', 'รองรับเฉพาะไฟล์ CSV');
    if (!exportAllowed(session.uid)) return codedError(429, 'EXPORT_RATE_LIMITED', 'ส่งออกรายงานบ่อยเกินไป');
    const query = reportQuery(request, name);
    if (query.error) return query.error;

    try {
        const report = await getReport(name, session, query, { exportAll: true });
        if (report.items.length > MAX_EXPORT) return codedError(413, 'REPORT_EXPORT_LIMIT', 'ข้อมูลเกินจำนวนที่ส่งออกได้');
        await writeAdminAudit({
            organizationId: session.organizationId,
            actorUserId: session.uid,
            action: 'EXPORT',
            entity: 'REPORT',
            entityId: null,
            message: 'Report exported',
            details: { report: name, rowCount: report.items.length },
        });
        const columns = reportExportColumns(name, { includeEmail: session.isAdmin && query.filters.includeEmail });
        return new NextResponse(csv(report.items, columns), {
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="${name}.csv"`,
                'Cache-Control': 'no-store',
            },
        });
    } catch (error) {
        if (error?.code === 'REPORT_NOT_FOUND') return reportNotFound();
        return codedError(500, 'REPORT_EXPORT_FAILED', 'ไม่สามารถส่งออกรายงานได้');
    }
}
