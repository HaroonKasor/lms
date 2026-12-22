/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/reports/core', () => ({
    reportQuery: jest.fn(() => ({ page: 1, pageSize: 20, filters: {} })),
    getReport: jest.fn(), exportAllowed: jest.fn(), csv: jest.fn(), MAX_EXPORT: 50000,
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { csv, exportAllowed, getReport, reportQuery } from '@/lib/reports/core';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { GET as listReport } from './route';
import { GET as exportReport } from './export/route';

const ADMIN = { uid: 1, isAdmin: true, organizationId: 4 };
const INSTRUCTOR = { uid: 2, isAdmin: false, organizationId: 4 };
const context = (name) => ({ params: Promise.resolve({ name }) });
const request = (path) => new Request(`http://localhost${path}`);

describe('Phase 5 report access and exports', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        getReport.mockResolvedValue({ items: [{ courseId: 7, learnerName: 'Learner' }], total: 1, page: 1, pageSize: 20 });
        exportAllowed.mockReturnValue(true);
        csv.mockReturnValue('\uFEFFcourseId\r\n"7"\r\n');
        writeAdminAudit.mockResolvedValue({ id: 1 });
    });

    test.each(['learner-status', 'examination-score', 'attempt-history', 'certificates', 'lrs'])('%s has anonymous/learner denial and scoped instructor/admin access', async (name) => {
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 401 }) });
        expect((await listReport(request(`/api/admin/reports/${name}`), context(name))).status).toBe(401);
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 403 }) });
        expect((await listReport(request(`/api/admin/reports/${name}`), context(name))).status).toBe(403);
        requireSession.mockResolvedValueOnce({ session: INSTRUCTOR, response: null });
        expect((await listReport(request(`/api/admin/reports/${name}`), context(name))).status).toBe(200);
        expect(getReport).toHaveBeenLastCalledWith(name, INSTRUCTOR, expect.any(Object));
        requireSession.mockResolvedValueOnce({ session: ADMIN, response: null });
        expect((await listReport(request(`/api/admin/reports/${name}`), context(name))).status).toBe(200);
        expect(getReport).toHaveBeenLastCalledWith(name, ADMIN, expect.any(Object));
    });

    test('passes the same query filters to export, preserves instructor scope, and writes one audit row', async () => {
        requireSession.mockResolvedValue({ session: INSTRUCTOR, response: null });
        const response = await exportReport(request('/api/admin/reports/learner-status/export?format=csv&courseId=7&groupId=5'), context('learner-status'));
        expect(response.status).toBe(200);
        expect(reportQuery).toHaveBeenCalledWith(expect.any(Request), 'learner-status');
        expect(getReport).toHaveBeenCalledWith('learner-status', INSTRUCTOR, expect.any(Object), { exportAll: true });
        expect(writeAdminAudit).toHaveBeenCalledTimes(1);
        expect(response.headers.get('content-type')).toContain('text/csv');
    });

    test('does not write an audit row when an export exceeds the 50k cap', async () => {
        requireSession.mockResolvedValue({ session: ADMIN, response: null });
        getReport.mockResolvedValue({ items: Array.from({ length: 50001 }, () => ({})) });
        const response = await exportReport(request('/api/admin/reports/lrs/export?format=csv'), context('lrs'));
        expect(response.status).toBe(413);
        expect(writeAdminAudit).not.toHaveBeenCalled();
    });

    test('returns 429 after the export rate limit', async () => {
        requireSession.mockResolvedValue({ session: ADMIN, response: null });
        exportAllowed.mockReturnValue(false);
        expect((await exportReport(request('/api/admin/reports/lrs/export?format=csv'), context('lrs'))).status).toBe(429);
        expect(getReport).not.toHaveBeenCalled();
    });
});
