/** @jest-environment node */

jest.mock('@/lib/course-authoring/route-utils', () => ({
  authoringRequest: jest.fn().mockResolvedValue({
    organizationId: 1, session: { uid: 4, role: 'instructor', isAdmin: false },
  }),
  managedCourse: jest.fn().mockRejectedValue(Object.assign(new Error('You may only manage courses you created.'), { code: 'COURSE_FORBIDDEN' })),
  mapAuthoringCourse: jest.fn(),
  replaceCourseRelations: jest.fn(),
  respondAuthoringError: jest.fn((error) => new Response(JSON.stringify({ error: { code: error.code, message: error.message } }), { status: 403 })),
  validateCourseBasics: jest.fn(),
  validateCourseBinding: jest.fn(),
  validateExamSetReferences: jest.fn(),
}));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/course-authoring/service', () => ({ assertNoEnrollments: jest.fn(), prepareCourseData: jest.fn() }));

import { GET } from './route';
import { managedCourse } from '@/lib/course-authoring/route-utils';

test('an instructor course read is delegated to the own-only managedCourse guard', async () => {
  const response = await GET(new Request('http://localhost'), { params: Promise.resolve({ id: '12' }) });
  expect(managedCourse).toHaveBeenCalledWith('12', 1, expect.objectContaining({ uid: 4 }), expect.any(Object));
  expect(response.status).toBe(403);
});
