/** @jest-environment node */
// QA round 5 R5-5: the audit list follows the admin paging contract.
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 1, isAdmin: true, role: 'admin' }, response: null })) }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/request-validation', () => ({ readJsonBody: jest.fn() }));
jest.mock('@/lib/server/admin-audit', () => ({ listAdminAuditLogs: jest.fn(async ({ limit, page }) => ({ items: [], totalCount: 0, page, limit })), writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/admin-audit-access', () => ({ canAccessAdminAudit: jest.fn(() => true) }));

import { listAdminAuditLogs } from '@/lib/server/admin-audit';
import { GET } from './route';

const list = (query) => GET(new Request(`http://localhost/api/admin/audit${query}`));

beforeEach(() => jest.clearAllMocks());

test.each([
    ['?limit=0', 'limit'], ['?limit=201', 'limit'], ['?limit=-5', 'limit'], ['?limit=2.5', 'limit'], ['?limit=abc', 'limit'],
    ['?pageSize=0', 'pageSize'], ['?pageSize=9999', 'pageSize'],
    ['?page=0', 'page'], ['?page=10001', 'page'], ['?page=1e3', 'page'], ['?page=-1', 'page'],
])('%s is 400 INVALID_PAGINATION and nothing is read', async (query, field) => {
    const response = await list(query);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'INVALID_PAGINATION', field } });
    expect(listAdminAuditLogs).not.toHaveBeenCalled();
});

test.each([
    ['', 50, 1], ['?limit=20&page=3', 20, 3], ['?pageSize=5', 5, 1], ['?limit=200&page=10000', 200, 10000],
])('%s pages with limit %i, page %i', async (query, limit, page) => {
    const response = await list(query);
    expect(response.status).toBe(200);
    expect(listAdminAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ limit, page }));
    await expect(response.json()).resolves.toMatchObject({ page, pageSize: limit });
});
