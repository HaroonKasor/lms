/** @jest-environment node */
import {
    catalogHref,
    catalogQueryString,
    cleanQuery,
    clearCatalogAll,
    clearCatalogFilters,
    countFilters,
    hasNarrowing,
    parseCatalogQuery,
    parseSearchQuery,
    patchCatalogQuery,
    queryTerms,
    searchHref,
    toggleCategory,
} from './query';

const DEFAULTS = { q: '', categories: [], level: '', format: '', free: false, sort: 'popular', page: 1 };

describe('parseCatalogQuery', () => {
    it('returns defaults for an empty URL', () => {
        expect(parseCatalogQuery({})).toEqual(DEFAULTS);
        expect(parseCatalogQuery(new URLSearchParams(''))).toEqual(DEFAULTS);
        expect(parseCatalogQuery(undefined)).toEqual(DEFAULTS);
    });

    it('reads every known param from a Next searchParams object', () => {
        expect(parseCatalogQuery({ q: '  Excel  ', category: ['3', 'office'], level: 'Beginner', format: 'MEDIA', free: 'true', sort: 'newest', page: '2' })).toEqual({
            q: 'Excel',
            categories: ['3', 'office'],
            level: 'beginner',
            format: 'media',
            free: true,
            sort: 'newest',
            page: 2,
        });
    });

    it('ignores unknown params and falls back on bad values instead of failing', () => {
        const parsed = parseCatalogQuery(new URLSearchParams('foo=bar&level=expert&format=pdf&sort=price&free=yes&page=-1&__proto__=x'));
        expect(parsed).toEqual(DEFAULTS);
        expect(parseCatalogQuery({ page: '0' }).page).toBe(1);
        expect(parseCatalogQuery({ page: '10001' }).page).toBe(1);
        expect(parseCatalogQuery({ page: '1e3' }).page).toBe(1);
        expect(parseCatalogQuery({ page: '10000' }).page).toBe(10000);
        expect(parseCatalogQuery({ level: 'all' }).level).toBe('');
    });

    it('caps q at 100 characters and strips control characters', () => {
        const long = 'ก'.repeat(150);
        expect(parseCatalogQuery({ q: long }).q).toHaveLength(100);
        expect(cleanQuery('a\u0000b\nc\t  d')).toBe('a b c d');
        expect(cleanQuery('   ')).toBe('');
    });

    it('takes the first q when repeated, and never throws on arrays', () => {
        expect(parseCatalogQuery({ q: ['one', 'two'] }).q).toBe('one');
    });

    it('accepts comma lists, de-duplicates and caps categories at 20', () => {
        const many = Array.from({ length: 30 }, (_, i) => String(i + 1)).join(',');
        expect(parseCatalogQuery({ category: many }).categories).toHaveLength(20);
        expect(parseCatalogQuery({ category: ['3', '3,4', ' 4 '] }).categories).toEqual(['3', '4']);
        expect(parseCatalogQuery({ categories: '5,6' }).categories).toEqual(['5', '6']);
        expect(parseCatalogQuery({ category: 'x'.repeat(65) }).categories).toEqual([]);
    });
});

describe('catalogQueryString / catalogHref', () => {
    it('writes a canonical URL and leaves defaults out', () => {
        expect(catalogHref(DEFAULTS)).toBe('/courses');
        expect(catalogQueryString({ ...DEFAULTS, q: 'Excel', categories: ['3', '5'], level: 'beginner', format: 'media', free: true, sort: 'title', page: 3 })).toBe(
            'q=Excel&category=3&category=5&level=beginner&format=media&free=true&sort=title&page=3',
        );
    });

    it('round-trips through the parser', () => {
        const state = { ...DEFAULTS, q: 'PDPA ภาคปฏิบัติ', categories: ['22'], level: 'advanced', sort: 'newest', page: 2 };
        expect(parseCatalogQuery(new URLSearchParams(catalogQueryString(state)))).toEqual(state);
    });

    it('encodes hostile text instead of building a script URL', () => {
        const href = catalogHref({ ...DEFAULTS, q: 'javascript:alert(1)//"<x>' });
        expect(href.startsWith('/courses?q=')).toBe(true);
        expect(href).not.toMatch(/[<>"]/);
    });

    it('drops values the API would reject', () => {
        expect(catalogHref({ ...DEFAULTS, level: 'expert', format: 'pdf', sort: 'price', page: 0 })).toBe('/courses');
    });
});

describe('state changes', () => {
    it('goes back to page 1 on any change except paging', () => {
        const on3 = { ...DEFAULTS, page: 3 };
        expect(patchCatalogQuery(on3, { level: 'beginner' }).page).toBe(1);
        expect(patchCatalogQuery(on3, { page: 4 }).page).toBe(4);
        expect(toggleCategory(on3, 7)).toMatchObject({ categories: ['7'], page: 1 });
        expect(toggleCategory({ ...on3, categories: ['7'] }, '7').categories).toEqual([]);
    });

    it('"ล้างตัวกรอง" keeps the search text; "ล้างตัวกรองทั้งหมด" clears it too; both keep sort', () => {
        const state = { ...DEFAULTS, q: 'Excel', categories: ['3'], level: 'beginner', format: 'media', free: true, sort: 'title', page: 2 };
        expect(clearCatalogFilters(state)).toEqual({ ...DEFAULTS, q: 'Excel', sort: 'title' });
        expect(clearCatalogAll(state)).toEqual({ ...DEFAULTS, sort: 'title' });
        expect(countFilters(state)).toBe(4);
        expect(hasNarrowing({ ...DEFAULTS, q: 'x' })).toBe(true);
        expect(hasNarrowing(DEFAULTS)).toBe(false);
    });
});

describe('search URL', () => {
    it('parses q and type leniently', () => {
        expect(parseSearchQuery({ q: ' excel ', type: 'Paths' })).toEqual({ q: 'excel', type: 'paths' });
        expect(parseSearchQuery({ q: 'x', type: 'users' })).toEqual({ q: 'x', type: 'all' });
        expect(parseSearchQuery({})).toEqual({ q: '', type: 'all' });
    });

    it('builds /search links', () => {
        expect(searchHref({ q: 'excel', type: 'all' })).toBe('/search?q=excel');
        expect(searchHref({ q: 'excel', type: 'instructors' })).toBe('/search?q=excel&type=instructors');
        expect(searchHref({})).toBe('/search');
    });

    it('splits multi-word queries into suggestions', () => {
        expect(queryTerms('excl รายงานยอดขาย')).toEqual(['excl', 'รายงานยอดขาย']);
        expect(queryTerms('excel')).toEqual([]);
        expect(queryTerms('a bb cc dd ee')).toEqual(['bb', 'cc', 'dd']);
    });
});
