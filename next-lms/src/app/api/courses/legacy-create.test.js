/** @jest-environment node */
// 4b item 11: the legacy POST /api/courses records the creator, so instructor
// scoping (createdById) works for courses made through it.

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        category: { findFirst: jest.fn(async () => ({ id: 22n })) },
        course: { findFirst: jest.fn(async () => null), create: jest.fn(async ({ data }) => ({ id: 950n, ...data, sections: [] })) },
        course_reviews: { groupBy: jest.fn(async () => []) },
    },
}));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({ contentByCourseId: {}, thumbnailByCourseId: {}, autoApproveByCourseId: {}, courseSettingsByCourseId: {} })),
    getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })),
    setCourseAutoApprove: jest.fn(async () => null),
    setCourseContentId: jest.fn(async () => null),
    setCourseSettings: jest.fn(async () => null),
    setCourseThumbnail: jest.fn(async () => null),
}));

import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { POST } from './route';

test.each([
    ['admin', { uid: 1, role: 'admin', isAdmin: true }],
    ['instructor', { uid: 37, role: 'instructor', isAdmin: false }],
])('%s: the created course carries createdById and the organization', async (_label, session) => {
    requireSession.mockResolvedValue({ session, response: null });
    await POST(new Request('http://localhost/api/courses', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'คอร์สเดิม', categoryId: 22, courseCode: 'LEG-1' }),
    }));
    const { data } = prisma.course.create.mock.calls.at(-1)[0];
    expect(data.createdById).toBe(session.uid);
    expect(data.organization_id).toBe(8);
});

test('legacy course writes sanitise description HTML and make outcomes plain text', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
    await POST(new Request('http://localhost/api/courses', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'คอร์สเดิม', categoryId: 22, courseCode: 'LEG-RICH', description: '<p>qa<script>x()</script></p>', learningOutcomes: ['<p>ได้ผลลัพธ์</p>'] }),
    }));
    const { data } = prisma.course.create.mock.calls.at(-1)[0];
    expect(data.description).toBe('<p>qa</p>');
    expect(data.learningOutcomes).toEqual(['ได้ผลลัพธ์']);
});
