/** @jest-environment node */
// Security review H2: the legacy /api/courses and /api/courses/sections verbs
// apply the authoring ownership rule. An instructor gets 403 COURSE_FORBIDDEN
// on an admin-owned course for every verb, and nothing is written.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findFirst: jest.fn(), findMany: jest.fn(async () => []), count: jest.fn(async () => 0), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
        section: { findMany: jest.fn(async () => []), findUnique: jest.fn(), aggregate: jest.fn(async () => ({ _max: { orderNo: 0 } })), create: jest.fn(async ({ data }) => ({ id: 70, ...data })), update: jest.fn(async ({ data }) => ({ id: 70, ...data })), delete: jest.fn(), count: jest.fn(async () => 0) },
        learningProgress: { count: jest.fn(async () => 0) },
        course_reviews: { groupBy: jest.fn(async () => []) },
        category: { findFirst: jest.fn(async () => ({ id: 22n })) },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8), listUserRoleCodes: jest.fn(async () => []) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({ contentByCourseId: {}, thumbnailByCourseId: {}, autoApproveByCourseId: {}, courseSettingsByCourseId: {} })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
    setSectionSettings: jest.fn(async () => null),
    setCourseAutoApprove: jest.fn(async () => null),
    setCourseContentId: jest.fn(async () => null),
    setCourseSettings: jest.fn(async () => null),
    setCourseThumbnail: jest.fn(async () => null),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import * as courses from './route';
import * as sections from './sections/route';

const INSTRUCTOR = { uid: 3, role: 'instructor', isAdmin: false };
const ADMIN = { uid: 1, role: 'admin', isAdmin: true };
const ADMIN_COURSE = { id: 320, organization_id: 8, createdById: 36 };
const OWN_COURSE = { id: 321, organization_id: 8, createdById: 3 };
const json = (method, url, body) => new Request(`http://localhost${url}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: INSTRUCTOR, response: null });
    prisma.course.findFirst.mockImplementation(async ({ where }) => [ADMIN_COURSE, OWN_COURSE].find((c) => c.id === Number(where.id) && c.organization_id === where.organization_id) || null);
    prisma.section.findUnique.mockResolvedValue({ id: 70, courseId: 320, title: 'admin section', sectionType: 'lesson', maxLearner: null, isActive: true, isPublic: false });
});

const VERBS = [
    ['GET /api/courses/sections', () => sections.GET(json('GET', '/api/courses/sections?courseId=320'))],
    ['POST /api/courses/sections', () => sections.POST(json('POST', '/api/courses/sections', { courseId: 320, name: 'qa-bf hijack' }))],
    ['PUT /api/courses/sections', () => sections.PUT(json('PUT', '/api/courses/sections', { id: 70, courseId: 321, name: 'qa-bf renamed' }))],
    ['DELETE /api/courses/sections', () => sections.DELETE(json('DELETE', '/api/courses/sections?id=70'))],
    ['PUT /api/courses', () => courses.PUT(json('PUT', '/api/courses', { id: 320, name: 'qa-bf renamed', categoryId: 22 }))],
    ['DELETE /api/courses', () => courses.DELETE(json('DELETE', '/api/courses?id=320'))],
];

test.each(VERBS)('instructor x %s on an admin-owned course is 403 COURSE_FORBIDDEN and writes nothing', async (_label, call) => {
    const response = await call();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('COURSE_FORBIDDEN');
    for (const model of ['course', 'section']) for (const verb of ['create', 'update', 'delete']) expect(prisma[model][verb]?.mock?.calls?.length || 0).toBe(0);
    expect(prisma.section.findMany).not.toHaveBeenCalled();
    expect(writeAdminAudit).not.toHaveBeenCalled();
});

test('a section PUT is judged by the section\'s own course, not a body courseId the instructor owns', async () => {
    const response = await sections.PUT(json('PUT', '/api/courses/sections', { id: 70, courseId: 321, name: 'x' }));
    expect(response.status).toBe(403);
});

test('an unknown or other-organisation course is 404 COURSE_NOT_FOUND', async () => {
    const response = await sections.GET(json('GET', '/api/courses/sections?courseId=999'));
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe('COURSE_NOT_FOUND');
});

test('the instructor may still manage their own course; admins any course', async () => {
    expect((await sections.GET(json('GET', '/api/courses/sections?courseId=321'))).status).toBe(200);
    expect((await sections.POST(json('POST', '/api/courses/sections', { courseId: 321, name: 'qa-bf own' }))).status).toBe(200);
    requireSession.mockResolvedValue({ session: ADMIN, response: null });
    expect((await sections.GET(json('GET', '/api/courses/sections?courseId=320'))).status).toBe(200);
    expect((await sections.DELETE(json('DELETE', '/api/courses/sections?id=70'))).status).toBe(200);
});

test('GET /api/courses lists only an instructor\'s own courses; the public list is not narrowed', async () => {
    await courses.GET(json('GET', '/api/courses'));
    expect(prisma.course.findMany.mock.calls[0][0].where).toMatchObject({ organization_id: 8, createdById: 3 });
    requireSession.mockResolvedValue({ session: ADMIN, response: null });
    await courses.GET(json('GET', '/api/courses'));
    expect(prisma.course.findMany.mock.calls[1][0].where).not.toHaveProperty('createdById');
    await courses.GET(json('GET', '/api/courses?public=true'));
    expect(prisma.course.findMany.mock.calls[2][0].where).not.toHaveProperty('createdById');
});

// P7-BUG-006: no server storage path in the staff list.
test('GET /api/courses selects no asset storagePath or metadata for staff', async () => {
    requireSession.mockResolvedValue({ session: ADMIN, response: null });
    prisma.course.findMany.mockResolvedValueOnce([{ id: 1, organization_id: 8, title: 'qa-bf', sections: [{ id: 2, title: 's', asset: { id: 3, assetType: 'document', title: 'f.pdf', publicUrl: null } }], categories: null }]);
    const response = await courses.GET(json('GET', '/api/courses'));
    expect(response.status).toBe(200);
    const query = prisma.course.findMany.mock.calls[0][0];
    expect(query.include.sections.include.asset).toEqual({ select: { id: true, assetType: true, title: true, publicUrl: true, uploadedAt: true } });
    expect(JSON.stringify(query)).not.toMatch(/storagePath|metadataJson/);
    expect(JSON.stringify(await response.json())).not.toMatch(/storagePath/);
});
