/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({
  requireSession: jest.fn().mockResolvedValue({
    session: { uid: 4, role: 'instructor', isAdmin: false }, response: null,
  }),
}));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { mediaCourse: { findUnique: jest.fn() } },
}));

import prisma from '@/lib/prisma';
import { GET } from './route';

test('an instructor cannot read another instructor media course', async () => {
  prisma.mediaCourse.findUnique.mockResolvedValue({
    id: 12,
    createdById: 99,
    items: [],
  });

  const response = await GET(new Request('http://localhost'), {
    params: Promise.resolve({ id: '12' }),
  });

  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual({
    error: { code: 'FORBIDDEN', message: 'You may only manage your own media courses' },
  });
});
