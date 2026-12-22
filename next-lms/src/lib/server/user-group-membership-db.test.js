/** @jest-environment node */
// P7-BUG-002: the membership write touches only rows that change, so a brand-new
// user's create takes no delete (gap) lock that parallel creates deadlock on.
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/rbac/group-permissions', () => ({ guardMembershipChange: jest.fn(async () => ({ carrying: false })) }));

import { guardMembershipChange } from '@/lib/rbac/group-permissions';
import { setUserGroups } from './user-group-membership-db';

const actor = { uid: 1, isAdmin: true };
function tx({ current = [], wanted = [] } = {}) {
    return {
        department_users: { findMany: jest.fn(async () => current.map((id) => ({ department_id: id }))), deleteMany: jest.fn(), createMany: jest.fn() },
        departmentGroupMetadata: { findMany: jest.fn(async () => wanted.map((id) => ({ departmentId: id }))) },
    };
}

beforeEach(() => jest.clearAllMocks());

test('a new user is inserted with no delete at all', async () => {
    const db = tx({ wanted: [10n] });
    await setUserGroups(db, { organizationId: 1, userId: 5, groups: ['learner'], actor });
    expect(db.department_users.deleteMany).not.toHaveBeenCalled();
    expect(db.department_users.createMany).toHaveBeenCalledWith({ data: [{ department_id: 10n, user_id: 5, organization_id: 1 }], skipDuplicates: true });
});

test('a change deletes only the dropped groups and inserts only the added ones', async () => {
    const db = tx({ current: [10n, 11n], wanted: [11n, 12n] });
    await setUserGroups(db, { organizationId: 1, userId: 5, groups: ['B', 'C'], actor });
    expect(db.department_users.deleteMany).toHaveBeenCalledWith({ where: { organization_id: 1, user_id: 5, department_id: { in: [10n] } } });
    expect(db.department_users.createMany).toHaveBeenCalledWith({ data: [{ department_id: 12n, user_id: 5, organization_id: 1 }], skipDuplicates: true });
    expect(guardMembershipChange).toHaveBeenCalledWith(db, expect.objectContaining({ before: [10n, 11n], after: [11n, 12n] }));
});

test('no change writes nothing; removing all deletes exactly the current rows', async () => {
    const same = tx({ current: [10n], wanted: [10n] });
    await setUserGroups(same, { organizationId: 1, userId: 5, groups: ['A'], actor });
    expect(same.department_users.deleteMany).not.toHaveBeenCalled();
    expect(same.department_users.createMany).not.toHaveBeenCalled();
    const none = tx({ current: [10n], wanted: [] });
    await setUserGroups(none, { organizationId: 1, userId: 5, groups: [], actor });
    expect(none.department_users.deleteMany).toHaveBeenCalledWith({ where: { organization_id: 1, user_id: 5, department_id: { in: [10n] } } });
});
