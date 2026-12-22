/** @jest-environment node */
// The catalogue page filters in-process; this proves it returns exactly what
// GET /api/catalog/courses returns for the same rows and filters.

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { course: { findMany: jest.fn() } } }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 1) }));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '198.51.100.7') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })) }));

import prisma from '@/lib/prisma';
import { GET as catalogGet } from '@/app/api/catalog/courses/route';
import { buildCatalog, filterCards, getPublicCards, loadCatalog, resolveCategoryTokens, catalogueCategories } from './catalogData';
import { parseCatalogQuery } from './query';

const cat = (id, name, slug) => ({ id, name, slug, isActive: true });
const OFFICE = cat(3, 'ทักษะสำนักงาน', 'office');
const LAW = cat(4, 'กฎหมาย', 'law');
const SAFETY = cat(5, 'ความปลอดภัย', 'safety');

function row(id, title, { category = OFFICE, level = 'beginner', type = 'media', enrolled = 0, instructor = null, description = '' } = {}) {
    return {
        id,
        title,
        description,
        level,
        estimatedMinutes: 60,
        coverImagePath: null,
        deletedAt: null,
        publishStatus: 'published',
        visibility: 'public',
        authoringType: null,
        authoringStatus: null,
        authoringVisibility: null,
        // Legacy visibility path: published + public + active category + an open round.
        categories: category,
        cohorts: [{ id: id * 10, status: 'open' }],
        course_instructors: instructor ? [{ organization_users: { users: { id: 9, username: 'x', profile: { firstName: instructor, lastName: '' } } } }] : [],
        _count: { enrollments: enrolled },
        // authoringType null → format 'video'; set the media flag for some rows below.
        ...(type === 'media' ? { authoringType: null } : {}),
    };
}

const ROWS = [
    row(1, 'Excel เพื่อการทำงาน', { enrolled: 18, instructor: 'ครูเอ' }),
    row(2, 'Excel สรุปรายงาน', { level: 'intermediate', enrolled: 4 }),
    row(3, 'PDPA ภาคปฏิบัติ', { category: LAW, enrolled: 30, description: 'กฎหมายคุ้มครองข้อมูล excel' }),
    row(4, 'ความปลอดภัยในที่ทำงาน', { category: SAFETY, level: 'advanced', enrolled: 4 }),
    row(5, 'Google Sheets วางแผนงาน', { enrolled: 0 }),
    row(6, 'การนำเสนออย่างมั่นใจ', { category: LAW, level: 'intermediate', enrolled: 7 }),
];

async function viaApi(qs) {
    const res = await catalogGet(new Request(`http://t.local/api/catalog/courses?${qs}`));
    return res.json();
}

beforeEach(() => {
    prisma.course.findMany.mockReset();
    prisma.course.findMany.mockResolvedValue(ROWS);
});

describe('parity with GET /api/catalog/courses', () => {
    const cases = [
        '',
        'q=excel',
        'q=EXCEL&sort=title',
        'q=ครูเอ',
        'level=intermediate',
        'category=4',
        'category=office&category=4',
        'level=beginner&category=3&sort=newest',
        'free=true',
        'format=video',
        'format=media',
        'sort=title&pageSize=12',
        'q=zzzz',
    ];
    it.each(cases)('same items and total for "%s"', async (qs) => {
        const api = await viaApi(qs);
        const cards = await getPublicCards();
        const page = buildCatalog(cards, parseCatalogQuery(new URLSearchParams(qs)));
        expect(page.total).toBe(api.total);
        expect(page.items.map((x) => x.id)).toEqual(api.items.map((x) => x.id));
        expect(page.items).toEqual(api.items);
    });
});

describe('buildCatalog', () => {
    let cards;
    beforeEach(async () => {
        cards = await getPublicCards();
    });

    it('counts each facet with the other filters but not its own', () => {
        const data = buildCatalog(cards, parseCatalogQuery({ level: 'beginner', category: '3' }));
        expect(data.total).toBe(2);
        // Levels are counted inside category 3 only, ignoring the level filter.
        expect(data.facets.levels).toEqual([
            { id: 'beginner', count: 2 },
            { id: 'intermediate', count: 1 },
            { id: 'advanced', count: 0 },
        ]);
        expect(data.facets.levelTotal).toBe(3);
        // Categories are counted among beginner courses, ignoring the category filter.
        expect(Object.fromEntries(data.facets.categories.map((c) => [c.id, c.count]))).toEqual({ 3: 2, 4: 1, 5: 0 });
        // Every catalogue category stays listed, biggest first.
        expect(data.facets.categories.map((c) => c.name)).toEqual(['ทักษะสำนักงาน', 'กฎหมาย', 'ความปลอดภัย']);
    });

    it('turns slugs into ids and drops unknown categories', () => {
        const categories = catalogueCategories(cards);
        expect(resolveCategoryTokens(['OFFICE', '4', 'nope', '999', '3'], categories)).toEqual(['3', '4']);
        const data = buildCatalog(cards, parseCatalogQuery({ category: 'nope' }));
        expect(data.query.categories).toEqual([]);
        expect(data.total).toBe(ROWS.length);
    });

    it('clamps a page past the end to the last page', () => {
        const data = buildCatalog(cards, parseCatalogQuery({ page: '99' }), { pageSize: 4 });
        expect(data.pageCount).toBe(2);
        expect(data.page).toBe(2);
        expect(data.items).toHaveLength(2);
        expect(data.query.page).toBe(2);
    });

    it('offers popular courses and category suggestions only when nothing matches', () => {
        const none = buildCatalog(cards, parseCatalogQuery({ q: 'zzzz' }));
        expect(none.total).toBe(0);
        expect(none.popular.map((x) => x.id)).toEqual([3, 1, 6]);
        expect(none.suggestions.map((x) => x.name)).toEqual(['ทักษะสำนักงาน', 'กฎหมาย', 'ความปลอดภัย']);
        const some = buildCatalog(cards, parseCatalogQuery({}));
        expect(some.popular).toEqual([]);
        expect(some.suggestions).toEqual([]);
    });

    it('reports an empty catalogue separately from an empty filter', () => {
        const data = buildCatalog([], parseCatalogQuery({}));
        expect(data.catalogueSize).toBe(0);
        expect(data.total).toBe(0);
    });

    it('filterCards can skip one group', () => {
        const query = parseCatalogQuery({ level: 'advanced', category: '3' });
        expect(filterCards(cards, { ...query, categories: ['3'] }).length).toBe(0);
        expect(filterCards(cards, { ...query, categories: ['3'] }, 'level').length).toBe(3);
    });
});

describe('loadCatalog', () => {
    it('returns a coded error without the database message when loading fails', async () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        prisma.course.findMany.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3306 password=secret'), { code: 'ECONNREFUSED' }));
        const result = await loadCatalog(parseCatalogQuery({}));
        expect(result).toEqual({ error: { code: 'INTERNAL_ERROR' } });
        expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|ECONNREFUSED 127/);
        spy.mockRestore();
    });
});
