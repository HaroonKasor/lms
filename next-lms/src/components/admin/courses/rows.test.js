import {
    canHide,
    canPublish,
    courseStatus,
    courseVisibility,
    filterCourses,
    isComplete,
    pageOf,
    parseQuery,
    publishingPayload,
    queryToSearch,
    registrationSummary,
} from './rows';

const NOW = new Date('2026-11-14T05:00:00.000Z');

const course = (over = {}) => ({
    id: 10,
    courseCode: 'SAF-001',
    title: 'ความปลอดภัยในที่ทำงาน',
    titleEn: 'Workplace safety',
    categoryId: 22,
    authoringType: 'CLASSROOM',
    authoringStatus: 'active',
    authoringVisibility: 'public',
    authoringApproval: 'auto',
    authoringCertificate: 'none',
    autoApproveCertificate: null,
    allowCertificatePrint: null,
    description: 'รายละเอียด',
    instructorIds: [37],
    cohorts: [],
    ...over,
});

describe('course status and visibility', () => {
    test('a course without publishing choices is a draft', () => {
        expect(courseStatus(course({ authoringApproval: null }))).toBe('draft');
        expect(courseStatus(course({ authoringCertificate: null }))).toBe('draft');
        expect(courseStatus(course())).toBe('active');
        expect(courseStatus(course({ authoringStatus: 'inactive' }))).toBe('inactive');
    });

    test('visibility falls back to the legacy column', () => {
        expect(courseVisibility(course({ authoringVisibility: 'hidden' }))).toBe('hidden');
        expect(courseVisibility(course({ authoringVisibility: null, visibility: 'public' }))).toBe('public');
        expect(courseVisibility(course({ authoringVisibility: null, visibility: 'private' }))).toBe('hidden');
    });
});

describe('registrationSummary', () => {
    test('none, open (counting only active rounds in their window) and closed', () => {
        expect(registrationSummary(course(), NOW)).toEqual({ kind: 'none', count: 0 });
        const open = { authoringStatus: 'active', registration_start: '2026-11-01T00:00:00Z', registration_end: null };
        const closed = { authoringStatus: 'active', registration_start: null, registration_end: '2026-11-01T00:00:00Z' };
        const inactive = { authoringStatus: 'inactive', registration_start: null, registration_end: null };
        const inherits = { authoringStatus: null, registration_start: null, registration_end: null };
        expect(registrationSummary(course({ cohorts: [open, closed, inactive, inherits] }), NOW)).toEqual({ kind: 'open', count: 2 });
        expect(registrationSummary(course({ cohorts: [closed, inactive] }), NOW)).toEqual({ kind: 'closed', count: 0 });
    });
});

describe('bulk eligibility (never offer what the PATCH will refuse)', () => {
    test('drafts and incomplete courses cannot be published or hidden', () => {
        expect(isComplete(course({ authoringApproval: null }))).toBe(false);
        expect(isComplete(course({ description: '' }))).toBe(false);
        expect(isComplete(course({ instructorIds: [] }))).toBe(false);
        expect(isComplete(course({ authoringType: 'MEDIA', mediaCourseId: null }))).toBe(false);
        expect(isComplete(course({ authoringCertificate: 'issue', autoApproveCertificate: true, allowCertificatePrint: null }))).toBe(false);
        expect(isComplete(course())).toBe(true);
    });

    test('publish only what is not already live; hide only what is public', () => {
        expect(canPublish(course())).toBe(false);
        expect(canPublish(course({ authoringStatus: 'inactive' }))).toBe(true);
        expect(canPublish(course({ authoringVisibility: 'hidden' }))).toBe(true);
        expect(canHide(course())).toBe(true);
        expect(canHide(course({ authoringVisibility: 'hidden' }))).toBe(false);
    });

    test('publishingPayload sends the full set the API requires, EXAM never issues', () => {
        expect(publishingPayload(course({ authoringStatus: 'inactive' }), { status: 'active', visibility: 'public' })).toEqual({
            status: 'active',
            visibility: 'public',
            approval: 'auto',
            certificate: 'none',
            autoApproveCertificate: undefined,
            allowPrint: undefined,
            certificateTemplateKey: undefined,
        });
        expect(publishingPayload(course({ authoringType: 'EXAM', authoringCertificate: 'issue' })).certificate).toBe('none');
    });
});

describe('query, filter, sort, page', () => {
    const list = [
        course({ id: 1, courseCode: 'B-2', title: 'บี', authoringType: 'MEDIA', mediaCourseId: 4, categoryId: 1 }),
        course({ id: 3, courseCode: 'A-1', title: 'เอ', authoringApproval: null, categoryId: 2 }),
        course({ id: 2, courseCode: 'C-3', title: 'Excel', authoringStatus: 'inactive', categoryId: 1 }),
    ];

    test('parseQuery drops unknown values', () => {
        expect(parseQuery(new URLSearchParams('status=bogus&type=EXAM&category=x&page=-4&sort=title-desc'))).toEqual({
            q: '',
            status: '',
            type: 'EXAM',
            category: '',
            page: 1,
            sort: { key: 'title', direction: 'desc' },
        });
        expect(queryToSearch({ q: 'ex', status: 'draft', type: '', category: '1', page: 2, sort: null })).toBe('?q=ex&status=draft&category=1&page=2');
    });

    test('newest first by default; search, status, type and category filters', () => {
        const base = { q: '', status: '', type: '', category: '', page: 1, sort: null };
        expect(filterCourses(list, base).map((x) => x.id)).toEqual([3, 2, 1]);
        expect(filterCourses(list, { ...base, q: 'excel' }).map((x) => x.id)).toEqual([2]);
        expect(filterCourses(list, { ...base, status: 'draft' }).map((x) => x.id)).toEqual([3]);
        expect(filterCourses(list, { ...base, type: 'MEDIA' }).map((x) => x.id)).toEqual([1]);
        expect(filterCourses(list, { ...base, category: '1' }).map((x) => x.id)).toEqual([2, 1]);
        expect(filterCourses(list, { ...base, sort: { key: 'code', direction: 'asc' } }).map((x) => x.courseCode)).toEqual(['A-1', 'B-2', 'C-3']);
    });

    test('pageOf clamps the page', () => {
        const rows = Array.from({ length: 23 }, (_, i) => i);
        expect(pageOf(rows, 9, 10)).toEqual({ page: 3, rows: [20, 21, 22] });
    });
});
