/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/group-directory-db', () => ({ listGroupsFromDb: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { listGroupsFromDb } from '@/lib/server/group-directory-db';
import { GET } from './route';

test('active groups are available to an instructor as ID/name options only', async () => {
    requireSession.mockResolvedValue({ session: { uid: 2, role: 'instructor' }, response: null }); listGroupsFromDb.mockResolvedValue({ groups: [{ id: 1, name: 'Active', isActive: true, code: 'SECRET' }, { id: 2, name: 'Inactive', isActive: false }] });
    const body = await (await GET(new Request('http://localhost/api/groups/options'))).json();
    expect(body).toEqual({ items: [{ id: 1, name: 'Active' }] });
    expect(requireSession).toHaveBeenCalledWith(expect.any(Request), { requireAdmin: true, allowInstructor: true });
});
