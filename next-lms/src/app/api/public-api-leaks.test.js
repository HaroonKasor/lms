/** @jest-environment node */
/**
 * Anonymous public endpoints must never serialize user secrets, PII or internal
 * columns. Each mock returns raw, over-wide rows (password hash, email, phone,
 * tokens, org ids, config JSON) so the route's own allowlist is what is tested.
 * No endpoint below intentionally returns a public contact email.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findMany: jest.fn(), findFirst: jest.fn() },
        course_reviews: { groupBy: jest.fn(), aggregate: jest.fn(), findMany: jest.fn() },
        enrollment: { count: jest.fn(), findFirst: jest.fn() },
        learning_paths: { findMany: jest.fn(), findFirst: jest.fn() },
        user: { findUnique: jest.fn(), findMany: jest.fn() },
        certificate: { findUnique: jest.fn() },
        helpCategory: { findMany: jest.fn(), findUnique: jest.fn() },
        helpArticle: { findMany: jest.fn(), findFirst: jest.fn() },
        mediaItem: { findUnique: jest.fn() },
        $queryRaw: jest.fn(),
    },
}));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/auth', () => ({
    getRequestIp: jest.fn(() => '198.51.100.7'),
    getRequestSession: jest.fn(async () => null),
    requireSession: jest.fn(async () => ({ response: new Response(null, { status: 401 }) })),
}));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));
jest.mock('@/lib/server/compat-db', () => ({
    getCourseCompatMaps: jest.fn(async () => ({
        contentByCourseId: { 12: 'tincan-internal-id' },
        thumbnailByCourseId: {},
        autoApproveByCourseId: {},
        courseSettingsByCourseId: { 12: { instructor: 'ครูเอ', webboard: true, adminNote: 'internal' } },
    })),
    getSectionCompatMaps: jest.fn(async () => ({
        sectionSettingsBySectionId: { 70: { sessionCode: 'S1', groups: ['HR-Private-Group'], adminToken: 'tok' } },
    })),
    setCourseAutoApprove: jest.fn(), setCourseContentId: jest.fn(), setCourseSettings: jest.fn(), setCourseThumbnail: jest.fn(),
}));
jest.mock('@/lib/server/admin-audit', () => ({ writeAdminAudit: jest.fn() }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => true) }));
jest.mock('@/lib/assessment/repository', () => ({ findAssessmentBySlug: jest.fn() }));
jest.mock('@/lib/media/access', () => ({ canPlayMedia: jest.fn(async () => true) }));
jest.mock('@/lib/media/storage', () => ({ resolveMediaPath: jest.fn() }));

import prisma from '@/lib/prisma';
import { findAssessmentBySlug } from '@/lib/assessment/repository';
import { resolveMediaPath } from '@/lib/media/storage';
import { COURSE_CARD_KEYS } from '@/lib/server/public-catalogue';
import { GET as catalogGet } from './catalog/courses/route';
import { GET as coursesGet } from './courses/route';
import { GET as courseDetailGet } from './courses/[id]/route';
import { GET as searchGet } from './search/route';
import { POST as courseFinderPost } from './course-finder/route';
import { GET as pathsGet } from './paths/route';
import { GET as pathDetailGet } from './paths/[id]/route';
import { GET as instructorGet } from './instructors/[id]/route';
import { GET as assessmentGet } from './assessments/[slug]/route';
import { GET as certificateVerifyGet } from './certificates/verify/[code]/route';
import { GET as reviewsGet } from './course-reviews/route';
import { GET as helpCategoriesGet } from './help/categories/route';
import { GET as helpCategoryGet } from './help/categories/[slug]/route';
import { GET as helpArticleGet } from './help/articles/[slug]/route';
import { GET as helpSearchGet } from './help/search/route';
import { GET as helpPopularGet } from './help/popular/route';
import { GET as contactTopicsGet } from './contact/topics/route';
import { GET as mediaStreamGet } from './media/stream/[id]/route';
import { GET as healthGet } from './health/route';

const SENSITIVE = /password|hash|token|secret|email|phone/i;
const SECRET_VALUES = ['$2b$10$privatehash', 'teacher@private.test', '0812345678', 'HR-Private-Group', 'super-secret'];

function keysDeep(value, out = []) {
    if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
    else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) { out.push(key); keysDeep(child, out); }
    }
    return out;
}

function expectNoSensitiveData(body) {
    expect(keysDeep(body).filter((key) => SENSITIVE.test(key))).toEqual([]);
    const text = JSON.stringify(body);
    for (const value of SECRET_VALUES) expect(text).not.toContain(value);
}

/** Prisma args must use `select` only, and never name a private column. */
function expectSelectOnly(mockFn) {
    for (const [args] of mockFn.mock.calls) {
        const keys = keysDeep(args);
        expect(keys).not.toContain('include');
        expect(keys.filter((key) => SENSITIVE.test(key))).toEqual([]);
    }
}

const ctx = (params) => ({ params: Promise.resolve(params) });
const get = (url) => new Request(`http://localhost${url}`);

const rawUser = () => ({
    id: 4, username: 'teacher', email: 'teacher@private.test', passwordHash: '$2b$10$privatehash',
    emailVerified: true, status: 'active', lastLoginAt: new Date('2026-01-01T00:00:00Z'), deletedAt: null,
    profile: {
        userId: 4, firstName: 'ครู', lastName: 'เอ', phone: '0812345678', birthdate: new Date('1990-01-01'),
        avatarUrl: '/avatars/4.png', headline: 'วิทยากร', bio: 'Bio', expertise: ['Excel'],
    },
});

const rawCourse = (overrides = {}) => ({
    id: 12, organization_id: 1, categoryId: 3, cover_asset_id: 9, courseCode: 'EXCEL-01', title: 'Excel เพื่อการทำงาน',
    titleEn: 'Excel', description: 'สูตรและตาราง', outcomeLine: null, learningOutcomes: [], language: 'th',
    requiresApproval: false, estimatedMinutes: 90, level: 'beginner', publishStatus: 'published', visibility: 'public',
    hasCertificate: true, certificateMode: 'auto', maxEnrollment: 30, createdById: 1, deletedAt: null, mediaCourseId: 5,
    authoringType: 'media', examCategoryKey: 'internal', authoringStatus: 'active', authoringVisibility: 'public',
    authoringApproval: 'auto', authoringCertificate: 'auto', autoApproveCertificate: true, allowCertificatePrint: true,
    certificateTemplateKey: 'tpl', preTestConfig: { secret: 'super-secret' }, postTestConfig: null,
    questionnaireSurveyKey: 'survey', registrationConfig: { apiToken: 'super-secret' }, coverImagePath: null,
    categories: { id: 3, organization_id: 1, name: 'Office', slug: 'office', isActive: true },
    cohorts: [{ id: 20, status: 'open', authoringStatus: 'active', authoringVisibility: 'public', name: 'รอบ 1', groupIds: [8], examConfig: { secret: 'super-secret' }, start_at: null, end_at: null, registration_start: null, registration_end: null, max_learners: 30, detail: null }],
    sections: [{ id: 70, title: 'บทที่ 1', orderNo: 1, sectionType: 'lesson', isActive: true, isPublic: true, isPreview: true, maxLearner: null }],
    course_instructors: [{ organization_id: 1, organization_users: { employee_code: 'EMP-1', users: rawUser() } }],
    learning_path_courses: [{ learning_paths: { id: 2, code: 'P-OFFICE', title: 'Office path', level: 'beginner', status: 'published', created_by: 1 } }],
    enrollments: [{ id: 1, userId: 99 }, { id: 2, userId: 98 }],
    _count: { enrollments: 2 },
    ...overrides,
});

const rawPath = () => ({
    id: 2, organization_id: 1, department_id: 7, code: 'P-OFFICE', title: 'Office path', description: 'Excel ทั้งหมด',
    level: 'beginner', audience: 'staff', cover_path: null, has_certificate: true, outcome_line: 'ใช้ Excel ได้',
    status: 'published', created_by: 1, created_at: new Date(),
    learning_path_courses: [{ is_required: true, courses: rawCourse() }],
});

beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.AI_PROVIDER;
});

test('GET /api/catalog/courses returns exactly the documented card fields', async () => {
    prisma.course.findMany.mockResolvedValue([
        rawCourse(),
        rawCourse({ id: 13, title: 'Word', _count: { enrollments: 9 } }),
    ]);
    const response = await catalogGet(get('/api/catalog/courses?sort=popular'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expectSelectOnly(prisma.course.findMany);
    expect(body.items.map((item) => item.id)).toEqual([13, 12]);
    for (const item of body.items) {
        expect(Object.keys(item).sort()).toEqual([...COURSE_CARD_KEYS].sort());
        for (const person of item.instructors) expect(Object.keys(person).sort()).toEqual(['id', 'name']);
    }
    expect(body.items[0]).toMatchObject({ enrollmentCount: 9, format: 'media', free: true, instructors: [{ id: 4, name: 'ครู เอ' }] });
    expect(body.facets).toEqual({
        categories: [{ id: 3, name: 'Office', count: 2 }],
        levels: [{ id: 'beginner', count: 2 }],
        formats: [{ id: 'media', count: 2 }],
        free: [{ id: 'true', count: 2 }],
    });
});

test('GET /api/courses?public=true keeps legacy fields but drops internal ones', async () => {
    prisma.course.findMany.mockResolvedValue([rawCourse({ authoringType: null })]);
    prisma.course_reviews.groupBy.mockResolvedValue([]);
    const response = await coursesGet(get('/api/courses?public=true'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expect(prisma.course.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null });
    const keys = keysDeep(body);
    for (const internal of ['organization_id', 'createdById', 'deletedAt', 'preTestConfig', 'registrationConfig', 'cohorts', 'categories', 'groups', 'tincanId', 'course_instructors', 'enrollments']) {
        expect(keys).not.toContain(internal);
    }
    expect(body[0]).toMatchObject({ id: 12, name: 'Excel เพื่อการทำงาน', courseCode: 'EXCEL-01', category: 'Office' });
    expect(body[0].sections[0]).toMatchObject({ id: 70, sessionCode: 'S1' });
});

test('GET /api/courses/:id returns public instructor fields only', async () => {
    prisma.course.findFirst.mockResolvedValue(rawCourse());
    prisma.course_reviews.aggregate.mockResolvedValue({ _avg: { rating: 4.5 }, _count: { _all: 2 } });
    prisma.enrollment.count.mockResolvedValue(2);
    const response = await courseDetailGet(get('/api/courses/12'), ctx({ id: '12' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expectSelectOnly(prisma.course.findFirst);
    expect(body.instructors).toEqual([{ id: 4, name: 'ครู เอ', avatar: '/avatars/4.png', bio: 'Bio', expertise: ['Excel'], headline: 'วิทยากร' }]);
    expect(keysDeep(body)).not.toContain('organization_id');
    expect(body).toMatchObject({
        coverUrl: null,
        mediaCourseId: 5,
        prerequisites: [],
        curriculum: [expect.objectContaining({ chapters: [], durationMinutes: 0 })],
        rounds: [expect.objectContaining({
            approvalMode: 'auto',
            seatsTotal: 30,
            seatsTaken: 0,
            enrollStart: null,
            enrollEnd: null,
            learnStart: null,
            learnEnd: null,
        })],
    });

    prisma.course.findFirst.mockResolvedValue(rawCourse({ authoringType: null, visibility: 'organization' }));
    expect((await courseDetailGet(get('/api/courses/12'), ctx({ id: '12' }))).status).toBe(404);
});

test('GET /api/search exposes public instructor fields only', async () => {
    prisma.course.findMany.mockResolvedValue([rawCourse()]);
    prisma.learning_paths.findMany.mockResolvedValue([rawPath()]);
    const response = await searchGet(get('/api/search?q=ครู&type=all'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expectSelectOnly(prisma.course.findMany);
    expect(body.instructors).toEqual([{ id: 4, name: 'ครู เอ', headline: 'วิทยากร', avatarUrl: '/avatars/4.png' }]);
});

test('POST /api/course-finder returns cards and sends only public fields to the model', async () => {
    prisma.course.findMany.mockResolvedValue([rawCourse()]);
    prisma.learning_paths.findMany.mockResolvedValue([rawPath()]);
    const request = () => new Request('http://localhost/api/course-finder', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'อยากเรียน Excel' }),
    });
    const stub = await courseFinderPost(request());
    expect(stub.status).toBe(200);
    const stubBody = await stub.json();
    expectNoSensitiveData(stubBody);
    expect(stubBody.courses.map((item) => item.id)).toEqual([12]);

    process.env.AI_PROVIDER = 'groq';
    process.env.GROQ_API_KEY = 'test-only';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        choices: [{ message: { content: '{"reply":"ok","courseIds":[12],"pathIds":[]}' } }],
    }), { status: 200 }));
    try {
        const ai = await courseFinderPost(request());
        expect(ai.status).toBe(200);
        expectNoSensitiveData(await ai.json());
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
        const prompt = sent.messages.map((m) => m.content).join('\n');
        const catalogue = JSON.parse(prompt.slice(prompt.indexOf('Catalogue: ') + 11, prompt.indexOf('\nUser text:')));
        expect(Object.keys(catalogue.courses[0]).sort()).toEqual(['description', 'format', 'id', 'level', 'title']);
        for (const value of [...SECRET_VALUES, 'teacher', 'EXCEL-01']) expect(prompt).not.toContain(value);
    } finally {
        fetchMock.mockRestore();
        delete process.env.GROQ_API_KEY;
    }
});

test('GET /api/paths and /api/paths/:id return allowlisted fields', async () => {
    prisma.learning_paths.findMany.mockResolvedValue([rawPath()]);
    const list = await pathsGet(get('/api/paths'));
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expectNoSensitiveData(listBody);
    expectSelectOnly(prisma.learning_paths.findMany);
    expect(keysDeep(listBody)).not.toContain('organization_id');
    expect(listBody[0].courses).toEqual([{ id: 12, courseCode: 'EXCEL-01', title: 'Excel เพื่อการทำงาน', titleEn: 'Excel', level: 'beginner' }]);

    prisma.learning_paths.findFirst.mockResolvedValue(rawPath());
    const detail = await pathDetailGet(get('/api/paths/2'), ctx({ id: '2' }));
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expectNoSensitiveData(detailBody);
    expectSelectOnly(prisma.learning_paths.findFirst);
    expect(detailBody.courses[0]).toMatchObject({ id: 12, isRequired: true });
    expect((await pathDetailGet(get('/api/paths/x'), ctx({ id: 'x' }))).status).toBe(404);
});

test('GET /api/instructors/:id returns a public profile only for someone teaching a public course', async () => {
    const user = { ...rawUser(), organization_users: [{ employee_code: 'EMP-1', course_instructors: [{ courses: rawCourse() }] }] };
    prisma.user.findUnique.mockResolvedValue(user);
    prisma.enrollment.count.mockResolvedValue(2);
    const response = await instructorGet(get('/api/instructors/4'), ctx({ id: '4' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expectSelectOnly(prisma.user.findUnique);
    expect(Object.keys(body).sort()).toEqual(['avatar', 'bio', 'courseCount', 'courses', 'expertise', 'headline', 'id', 'learnerCount', 'name']);

    prisma.user.findUnique.mockResolvedValue({ ...rawUser(), organization_users: [] });
    expect((await instructorGet(get('/api/instructors/4'), ctx({ id: '4' }))).status).toBe(404);
});

test('GET /api/assessments/:slug omits scoring and author data', async () => {
    findAssessmentBySlug.mockResolvedValue({
        id: 1, slug: 'office', title: 'Office', description: null, estimatedMinutes: 10, status: 'PUBLISHED', createdById: 1,
        skills: [{ id: 1, name: 'Excel', sortOrder: 0, assessmentId: 1 }],
        questions: [{ id: 10, skillId: 1, text: 'Q', type: 'single', sortOrder: 0, isActive: true, options: [{ id: 100, text: 'A', points: 3, sortOrder: 0 }] }],
        levelRules: [{ minPercent: 0 }], recommendations: [{ secretNote: 'super-secret' }],
    });
    const response = await assessmentGet(get('/api/assessments/office'), ctx({ slug: 'office' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expect(keysDeep(body)).not.toContain('points');
    expect(keysDeep(body)).not.toContain('createdById');
});

test('GET /api/certificates/verify/:code returns holder name, not account data', async () => {
    prisma.certificate.findUnique.mockResolvedValue({
        recipientName: 'Ada Learner', issuedAt: new Date('2026-01-02T00:00:00Z'), status: 'issued', learningPathId: null,
        learningPath: null, enrollment: { userId: 99, users: rawUser(), courses: { title: 'Excel', estimatedMinutes: 60 } },
    });
    const response = await certificateVerifyGet(get('/api/certificates/verify/x'), ctx({ code: 'cert_1234567890123456789012345678901234567890123' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expect(Object.keys(body).sort()).toEqual(['holderName', 'hours', 'issuedAt', 'status', 'title', 'type']);
});

test('GET /api/course-reviews?courseId= returns reviewer display fields only', async () => {
    prisma.course.findFirst.mockResolvedValue(rawCourse());
    prisma.course_reviews.findMany.mockResolvedValue([{ id: 1, enrollment_id: 5, course_id: 12, user_id: 4, rating: 5, review_text: 'ดี', is_public: true, created_at: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z') }]);
    prisma.user.findMany.mockResolvedValue([rawUser()]);
    const response = await reviewsGet(get('/api/course-reviews?courseId=12'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expectNoSensitiveData(body);
    expect(Object.keys(body.items[0]).sort()).toEqual(['comment', 'createdAt', 'id', 'rating', 'reviewer', 'updatedAt']);
    expect(Object.keys(body.items[0].reviewer).sort()).toEqual(['avatarUrl', 'name']);
});

test('GET /api/help/** returns help content fields only', async () => {
    const category = { id: 1, slug: 'account', title: 'บัญชี', iconKey: 'user', sortOrder: 1, createdBy: 1 };
    const article = { id: 9, slug: 'register', title: 'สมัคร', body: 'ข้อความ ใบประกาศ', popular: true, published: true, sortOrder: 1, updatedAt: new Date('2026-01-01T00:00:00Z'), authorEmail: 'teacher@private.test', categoryId: 1, category };
    prisma.helpCategory.findMany.mockResolvedValue([{ ...category, _count: { articles: 1 } }]);
    prisma.helpCategory.findUnique.mockResolvedValue({ ...category, articles: [article] });
    prisma.helpArticle.findFirst.mockResolvedValue(article);
    prisma.helpArticle.findMany.mockResolvedValue([article]);
    const responses = [
        await helpCategoriesGet(get('/api/help/categories')),
        await helpCategoryGet(get('/api/help/categories/account'), ctx({ slug: 'account' })),
        await helpArticleGet(get('/api/help/articles/register'), ctx({ slug: 'register' })),
        await helpSearchGet(get('/api/help/search?q=ใบประกาศ')),
        await helpPopularGet(get('/api/help/popular')),
    ];
    for (const response of responses) {
        expect(response.status).toBe(200);
        expectNoSensitiveData(await response.json());
    }
});

test('GET /api/contact/topics returns fixed topic items only', async () => {
    const response = await contactTopicsGet(get('/api/contact/topics?topic=organization'));
    const body = await response.json();
    expectNoSensitiveData(body);
    for (const topic of body.topics) expect(Object.keys(topic).sort()).toEqual(['id', 'label', 'selected']);
});

test('GET /api/media/stream/:id sends fixed safe headers and hides storage errors', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-test-'));
    const file = path.join(dir, 'clip.mp4');
    fs.writeFileSync(file, Buffer.alloc(32, 1));
    try {
        resolveMediaPath.mockReturnValue(file);
        prisma.mediaItem.findUnique.mockResolvedValue({ id: 3, type: 'MP4', filePath: 'clip.mp4', mimeType: 'text/html' });
        const response = await mediaStreamGet(get('/api/media/stream/3'), ctx({ id: '3' }));
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('video/mp4');
        expect(response.headers.get('x-content-type-options')).toBe('nosniff');
        const headerNames = [...response.headers.keys()];
        expect(headerNames.filter((name) => SENSITIVE.test(name))).toEqual([]);
        expect([...response.headers.values()].join(' ')).not.toContain(dir);
        await response.arrayBuffer();

        resolveMediaPath.mockReturnValue(path.join(dir, 'missing.mp4'));
        const missing = await mediaStreamGet(get('/api/media/stream/3'), ctx({ id: '3' }));
        expect(missing.status).toBe(500);
        const text = await missing.text();
        expect(text).not.toContain(dir);
        // Generic Thai message since 2026-11-14 (media jsonError hides every uncoded error).
        expect(JSON.parse(text)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' } });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('GET /api/health does not echo the database driver message', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error("Access denied for user 'lms'@'10.0.0.5' (using password: YES)"));
    const response = await healthGet();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain('10.0.0.5');
    expect(body.checks.database.error).toBe('Database check failed');
});
