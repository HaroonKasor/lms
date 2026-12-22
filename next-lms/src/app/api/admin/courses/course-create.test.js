/** @jest-environment node */
// 4b blocker: every POST /api/admin/courses (and /draft) was a 500 because the
// create had no organization_id. Admin and instructor creates must both work.

jest.mock('@/lib/prisma', () => {
    const tx = {
        course: {
            create: jest.fn(async ({ data }) => ({ id: 901n, ...data })),
            findUnique: jest.fn(async ({ where }) => ({ id: where.id, title: 'คอร์สใหม่' })),
        },
    };
    return {
        __esModule: true,
        default: {
            course: { findFirst: jest.fn(async () => null) },
            $transaction: jest.fn(async (work) => work(tx)),
            __tx: tx,
        },
    };
});
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn(async () => null) }));
jest.mock('@/lib/course-authoring/service', () => ({
    ...jest.requireActual('@/lib/course-authoring/service'),
    prepareCourseData: jest.fn((payload, existing, { draft }) => ({
        authoringType: 'CLASSROOM', mediaCourseId: null, examCategoryKey: null, description: payload.description ?? null,
        authoringStatus: draft ? 'inactive' : 'active', authoringVisibility: draft ? 'hidden' : 'public', authoringApproval: 'auto',
    })),
}));
jest.mock('@/lib/course-authoring/route-utils', () => {
    const actual = jest.requireActual('@/lib/course-authoring/route-utils');
    return {
        ...actual,
        validateCourseBasics: jest.fn(async (body) => ({ courseCode: body.courseCode, title: body.title, titleEn: body.titleEn, categoryId: 22n })),
        validateCourseBinding: jest.fn(async () => null),
        validateExamSetReferences: jest.fn(async () => null),
        replaceCourseRelations: jest.fn(async () => null),
        mapAuthoringCourse: jest.fn((course) => ({ id: Number(course.id), title: course.title })),
        managedCourse: jest.fn(async () => ({ id: 5n, courseCode: 'OLD-1', title: 'เดิม', titleEn: 'Old', categoryId: 22n, description: '<p>x</p>' })),
    };
});

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { POST } from './route';
import { POST as draftPOST } from './draft/route';
import { PATCH } from './[id]/route';

const body = { courseCode: 'C-901', title: 'คอร์สใหม่', titleEn: 'New course', categoryId: 22, description: '<p>x</p>', type: 'classroom', status: 'active', visibility: 'public', approval: 'auto' };
const request = (path, payload) => new NextRequest(`http://localhost${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: 'session=x' }, body: JSON.stringify(payload),
});

beforeEach(() => jest.clearAllMocks());

test.each([
    ['admin', { uid: 1, role: 'admin', isAdmin: true }],
    ['instructor', { uid: 37, role: 'instructor', isAdmin: false }],
])('%s: POST /api/admin/courses creates with the organization and the creator', async (_label, session) => {
    requireSession.mockResolvedValue({ session, response: null });
    const response = await POST(request('/api/admin/courses', body));
    expect(response.status).toBe(201);
    const { data } = prisma.__tx.course.create.mock.calls[0][0];
    expect(data.organization_id).toBe(8);
    expect(data.createdById).toBe(session.uid);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entity: 'COURSE', organizationId: 8 }));
});

test.each([
    ['admin', { uid: 1, role: 'admin', isAdmin: true }],
    ['instructor', { uid: 37, role: 'instructor', isAdmin: false }],
])('%s: POST /api/admin/courses/draft reaches the same create with saveDraft', async (_label, session) => {
    requireSession.mockResolvedValue({ session, response: null });
    const response = await draftPOST(request('/api/admin/courses/draft', { ...body, status: undefined }));
    expect(response.status).toBe(201);
    const { data } = prisma.__tx.course.create.mock.calls[0][0];
    expect(data.organization_id).toBe(8);
    expect(data.createdById).toBe(session.uid);
    expect(writeAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'SAVE_DRAFT' }));
});

test('4b item 2: PATCH to a code another course uses is 409 COURSE_CODE_EXISTS, not a ReferenceError 500', async () => {
    requireSession.mockResolvedValue({ session: { uid: 1, role: 'admin', isAdmin: true }, response: null });
    prisma.course.findFirst.mockResolvedValueOnce({ id: 77n });
    const response = await PATCH(new NextRequest('http://localhost/api/admin/courses/5', {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ courseCode: 'TAKEN-1' }),
    }), { params: Promise.resolve({ id: '5' }) });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toEqual(expect.objectContaining({ code: 'COURSE_CODE_EXISTS', field: 'courseCode' }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
});
