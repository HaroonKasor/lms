import { safeNextPath } from './safe-next-path';

test.each([
    ['/dashboard', '/dashboard'],
    ['/courses?level=beginner#top', '/courses?level=beginner#top'],
    [' /paths/7 ', '/paths/7'],
    ['/\\evil.com', null],
    ['//evil.com', null],
    ['/%2f%2fevil.com', null],
    ['/%5cevil.com', null],
    ['/safe%00path', null],
    ['https://evil.com', null],
    ['/'.concat('a'.repeat(512)), null],
])('safeNextPath(%p)', (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
});
