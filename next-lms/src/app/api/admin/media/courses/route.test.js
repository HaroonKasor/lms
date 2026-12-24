/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({
  requireSession: jest.fn().mockResolvedValue({
    session: { uid: 4, organizationId: 1, role: 'instructor', isAdmin: false }, response: null,
  }),
}));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { $transaction: jest.fn(), mediaCourse: { create: jest.fn() } },
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));

import prisma from '@/lib/prisma';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { POST } from './route';

const request = (body) => new Request('http://localhost:3005/api/admin/media/courses', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ title: 'Media course', ...body }),
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation(async (work) => work(prisma));
  prisma.mediaCourse.create.mockResolvedValue({ id: 12 });
});

test.each(['/api/auth/logout', 'https://evil.example/pixel.gif'])(
  'create rejects unsafe cover %s before writing or auditing',
  async (coverPath) => {
    const response = await POST(request({ coverPath }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'INVALID_COVER_IMAGE', message: 'รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น' },
    });
    expect(prisma.mediaCourse.create).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
  },
);

test.each([
  ['/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.png', '/api/uploads/image?file=1760000000000-0f8fad5b-d9cb-469f-a165-70867728950e.png'],
  [null, null],
  ['', null],
  [undefined, null],
])('create stores valid or cleared cover %s', async (coverPath, expected) => {
  const response = await POST(request({ coverPath }));
  expect(response.status).toBe(201);
  expect(prisma.mediaCourse.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ coverPath: expected, createdById: 4 }),
  }));
  expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({
    organizationId: 1, actorUserId: 4, action: 'CREATE', entity: 'MEDIA_COURSE', entityId: 12,
  }), prisma);
});
