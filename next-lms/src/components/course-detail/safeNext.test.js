import { courseReturnPath, safeNextPath, withNext } from './safeNext';

describe('safeNextPath — login modal `next` is same-site only', () => {
    it.each([
        ['/courses/46', '/courses/46'],
        ['/courses/46?enroll=1', '/courses/46?enroll=1'],
        ['/courses/46#reviews', '/courses/46#reviews'],
        ['  /dashboard  ', '/dashboard'],
    ])('keeps %p', (raw, expected) => {
        expect(safeNextPath(raw)).toBe(expected);
    });

    it.each([
        'https://evil.example/',
        'http:/evil.example',
        '//evil.example/x',
        '/\\evil.example',
        '\\\\evil.example',
        '/%2F%2Fevil.example',
        '/%5Cevil.example',
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'courses/46',
        '/courses\n/46',
        '/courses\t/46',
        `/${'a'.repeat(600)}`,
        '/%E0%A4%A',
        '',
        null,
        undefined,
        42,
        {},
    ])('rejects %p', (raw) => {
        expect(safeNextPath(raw)).toBeNull();
        expect(safeNextPath(raw, '/courses')).toBe('/courses');
    });

    it('builds the return path for a course and encodes next', () => {
        expect(courseReturnPath(46)).toBe('/courses/46?enroll=1');
        expect(courseReturnPath('abc')).toBe('/courses');
        expect(withNext('/login', '/courses/46?enroll=1')).toBe('/login?next=%2Fcourses%2F46%3Fenroll%3D1');
        expect(withNext('/login', 'https://evil.example')).toBe('/login');
    });
});
