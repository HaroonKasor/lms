/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/my-learning-summary', () => ({ buildMyLearningSummary: jest.fn(async () => ({ totals: { totalCourses: 2 }, courses: [] })) }));
jest.mock('@/lib/server/my-learning-summary-audit', () => ({ logMyLearningSummaryAccess: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { logMyLearningSummaryAccess } from '@/lib/server/my-learning-summary-audit';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { GET } from './route';

test('reading my own learning summary writes no audit row', async () => {
    requireSession.mockResolvedValue({ session: { uid: 7, role: 'learner', organizationId: 1 }, response: null });
    const response = await GET(new Request('http://localhost/api/my-learning-summary'));
    expect(response.status).toBe(200);
    expect(logMyLearningSummaryAccess).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});
