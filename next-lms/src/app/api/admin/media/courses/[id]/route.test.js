/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({
  requireSession: jest.fn().mockResolvedValue({
    session: { uid: 4, organizationId: 1, role: 'instructor', isAdmin: false }, response: null,
  }),
}));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { $transaction: jest.fn(), mediaCourse: { findUnique: jest.fn(), update: jest.fn() } },
}));

import prisma from '@/lib/prisma';
import { GET, PUT } from './route';
import { writeAdminAudit } from '@/lib/server/admin-audit';

jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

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
    error: { code: 'FORBIDDEN', message: 'คุณไม่มีสิทธิ์จัดการรายการนี้' },
  });
});

describe('cover update', () => {
  const cover = '/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.png';
  const params = { params: Promise.resolve({ id: '12' }) };
  const request = (body) => new Request('http://localhost:3005/api/admin/media/courses/12', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Media course', ...body }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (work) => work(prisma));
    prisma.mediaCourse.findUnique.mockResolvedValue({ id: 12, createdById: 4, coverPath: cover, items: [] });
    prisma.mediaCourse.update.mockResolvedValue({ id: 12 });
  });

  test.each(['/api/auth/logout', 'https://evil.example/pixel.gif'])(
    'rejects unsafe cover %s without writing or auditing',
    async (coverPath) => {
      const response = await PUT(request({ coverPath }), params);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: { code: 'INVALID_COVER_IMAGE', message: 'รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น' },
      });
      expect(prisma.mediaCourse.update).not.toHaveBeenCalled();
      expect(writeAdminAudit).not.toHaveBeenCalled();
    },
  );

  test.each([[cover, cover], [null, null], ['', null]])('sets or clears a cover %s', async (coverPath, expected) => {
    const response = await PUT(request({ coverPath }), params);
    expect(response.status).toBe(200);
    expect(prisma.mediaCourse.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ coverPath: expected }),
    }));
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: 1, actorUserId: 4, action: 'UPDATE', entity: 'MEDIA_COURSE', entityId: 12,
    }), prisma);
  });

  test('omitting coverPath preserves the stored cover', async () => {
    expect((await PUT(request({}), params)).status).toBe(200);
    expect(prisma.mediaCourse.update.mock.calls[0][0].data).not.toHaveProperty('coverPath');
  });

  test('an instructor cannot change another instructor’s cover', async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue({ id: 12, createdById: 99, items: [] });
    expect((await PUT(request({ coverPath: cover }), params)).status).toBe(403);
    expect(prisma.mediaCourse.update).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
  });
});
