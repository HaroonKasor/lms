import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { listCookieConsentLogs } from '@/lib/server/cookie-consent';
import { codedError } from '@/lib/server/api-errors';

function toCsvValue(value) {
    let text = String(value ?? '').trim();
    if (/^[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(items = []) {
    const header = [
        'Date/Time',
        'Consent ID',
        'User ID',
        'Choice',
        'Analytics',
        'Marketing',
        'Policy Version',
        'Source',
    ];

    const rows = items.map((row) => ([
        row.createdAt || '',
        row.consentId || '',
        row.userId ?? '',
        row.choice || '',
        row.categories?.analytics ? 'yes' : 'no',
        row.categories?.marketing ? 'yes' : 'no',
        row.policyVersion || '',
        row.source || '',
    ]));

    return [header, ...rows]
        .map((line) => line.map(toCsvValue).join(','))
        .join('\n');
}

export async function GET(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const format = String(searchParams.get('format') || '').trim().toLowerCase();
        const exportAll = format === 'csv' || searchParams.get('all') === '1';

        const result = await listCookieConsentLogs({
            page: Number(searchParams.get('page') || 1),
            limit: Number(searchParams.get('limit') || (exportAll ? 5000 : 20)),
            choice: searchParams.get('choice') || '',
            source: searchParams.get('source') || '',
            policyVersion: searchParams.get('policyVersion') || '',
            search: searchParams.get('search') || '',
            dateFrom: searchParams.get('dateFrom') || '',
            dateTo: searchParams.get('dateTo') || '',
            exportAll,
        });

        // IP address, user agent, username and email are not operationally
        // necessary for this report. Keep the raw values inside the consent
        // service only; this admin listing deliberately exposes no identity.
        const items = (result.items || []).map(({ requestedIp, userAgent, username, email, ...item }) => item);
        if (format === 'csv') {
            const csv = toCsv(items);
            const filename = `cookie-consent-logs-${Date.now()}.csv`;
            return new NextResponse(`\uFEFF${csv}`, {
                status: 200,
                headers: {
                    'Content-Type': 'text/csv; charset=utf-8',
                    'Content-Disposition': `attachment; filename="${filename}"`,
                    'Cache-Control': 'no-store',
                },
            });
        }

        return NextResponse.json({
            items,
            total: result.totalCount,
            page: result.page,
            pageSize: result.limit,
            facets: result.filters || {},
            // Compatibility aliases for the existing operations screen.
            totalCount: result.totalCount,
            limit: result.limit,
            filters: result.filters,
        });
    } catch (err) {
        console.error('[admin/cookie-consent-logs/GET] failed', err);
        return codedError(500, 'CONSENT_LOG_READ_FAILED', 'ไม่สามารถอ่านบันทึกการยินยอมได้');
    }
}
