/** @jest-environment node */
// 4c item 10: enrolment page source — users with groups and enrolment state.
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findMany: jest.fn() }, enrollment: { findMany: jest.fn() } } }));
jest.mock('@/lib/course-authoring/route-utils', () => ({
    ...jest.requireActual('@/lib/course-authoring/route-utils'),
    authoringRequest: jest.fn(async () => ({ organizationId: 8, session: { uid: 1, isAdmin: true } })),
    managedCourse: jest.fn(async () => ({ id: 53 })),
}));
jest.mock('@/lib/server/group-directory-db', () => ({ listGroupsFromDb: jest.fn(async () => ({ groups: [{ id: 10, code: 'SALES', name: 'ฝ่ายขาย' }, { id: 11, code: 'HR', name: 'บุคคล' }] })) }));
jest.mock('@/lib/server/user-group-membership-db', () => ({ getUserGroupMapByUserIds: jest.fn(async () => new Map([[1, ['SALES']], [2, ['HR']]])) }));

import prisma from '@/lib/prisma';
import { GET } from './route';

const get = (query = '') => GET(new Request(`http://localhost/x${query}`), { params: Promise.resolve({ id: '53' }) });
const user = (id, username) => ({ id, username, email: `${username}@example.test`, profile: { firstName: username.toUpperCase(), lastName: '' } });

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findMany.mockResolvedValue([user(1, 'anna'), user(2, 'ben'), user(3, 'cat')]);
    prisma.enrollment.findMany.mockResolvedValue([
        { id: 51, userId: 1, status: 'completed', cohort_id: 53, startedAt: null, progressPercent: 100 },
        { id: 52, userId: 2, status: 'pending', cohort_id: 53, startedAt: null, progressPercent: 0 },
    ]);
});

test('users come with their groups and enrolment state; no email', async () => {
    const body = await (await get()).json();
    expect(body.total).toBe(3);
    expect(body.items[0]).toEqual({ userId: 1, username: 'anna', displayName: 'ANNA', groups: [{ id: 10, name: 'ฝ่ายขาย' }], enrollment: { id: 51, status: 'completed', roundId: 53 } });
    expect(body.items[2].enrollment).toBeNull();
    expect(JSON.stringify(body)).not.toContain('@example.test');
    expect(prisma.user.findMany.mock.calls[0][0].select).not.toHaveProperty('email');
});

test.each([
    ['?state=none', [3]],
    ['?state=pending', [2]],
    ['?groupId=10', [1]],
    ['?groupId=11&state=pending', [2]],
])('filter %s', async (query, ids) => {
    const body = await (await get(query)).json();
    expect(body.items.map((item) => item.userId)).toEqual(ids);
});

test('q is a literal search on username and names, scoped to active organization members', async () => {
    await get('?q=a%25_');
    const { where } = prisma.user.findMany.mock.calls[0][0];
    expect(where).toEqual(expect.objectContaining({ status: 'active', deletedAt: null, organization_users: { some: { organization_id: 8 } } }));
    expect(JSON.stringify(where.OR)).toContain('a\\\\%\\\\_');
});

test('paging slices the filtered list', async () => {
    const body = await (await get('?page=2&pageSize=2')).json();
    expect(body.items.map((item) => item.userId)).toEqual([3]);
    expect(body.total).toBe(3);
});

test.each(['?state=bogus', '?groupId=x'])('bad filter %s → 400', async (query) => {
    expect((await get(query)).status).toBe(400);
});
