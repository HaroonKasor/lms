/** @jest-environment node */
// 4b item 3: uploaded covers are served (referenced only, sniffed, nosniff, cached).
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { course: { findFirst: jest.fn() } } }));
jest.mock('fs/promises', () => ({ readFile: jest.fn() }));

import { readFile } from 'fs/promises';
import prisma from '@/lib/prisma';
import { coverUrlFor, sniffImageType } from '@/lib/course-authoring/cover-url';
import { validateCoverImage } from '@/lib/course-authoring/rules';
import { GET } from './route';

const NAME = '0f8fad5b-d9cb-469f-a165-70867728950e.png';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const get = (org, file) => GET(new Request('http://localhost/x'), { params: Promise.resolve({ org, file }) });

beforeEach(() => jest.clearAllMocks());

test('coverUrlFor maps stored uploads and bundled images; anything else is null', () => {
    expect(coverUrlFor(`storage/course-covers/8/${NAME}`)).toBe(`/api/course-covers/8/${NAME}`);
    expect(coverUrlFor('/images/courses/excel.jpg')).toBe('/images/courses/excel.jpg');
    for (const bad of ['https://evil.example/x.png', '/uploads/x.png', 'storage/course-covers/8/../x.png', '/images/../.env.png', '', null]) expect(coverUrlFor(bad)).toBeNull();
});

test('validateCoverImage refuses external or unknown paths at save', () => {
    expect(() => validateCoverImage('https://evil.example/x.png')).toThrow(expect.objectContaining({ code: 'INVALID_COVER_IMAGE' }));
    expect(validateCoverImage(`storage/course-covers/8/${NAME}`)).toBe(`storage/course-covers/8/${NAME}`);
});

test('sniffImageType reads magic bytes only', () => {
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(Buffer.from('<html>'))).toBeNull();
});

test('a referenced cover is served with its sniffed type, nosniff and immutable caching', async () => {
    prisma.course.findFirst.mockResolvedValue({ id: 1 });
    readFile.mockResolvedValue(PNG);
    const response = await get('8', NAME);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toContain('immutable');
    expect(prisma.course.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { coverImagePath: `storage/course-covers/8/${NAME}` } }));
});

test('an upload no course references (never saved) is 404', async () => {
    prisma.course.findFirst.mockResolvedValue(null);
    expect((await get('8', NAME)).status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
});

test('bytes that do not match the extension are not served', async () => {
    prisma.course.findFirst.mockResolvedValue({ id: 1 });
    readFile.mockResolvedValue(Buffer.from('<html><script>x</script></html>'));
    expect((await get('8', NAME)).status).toBe(404);
});

test.each([['8', '..%2F.env'], ['x', NAME], ['8', 'not-a-uuid.png'], ['8', NAME.replace('.png', '.svg')]])('bad path %s/%s → 404 without a lookup', async (org, file) => {
    expect((await get(org, file)).status).toBe(404);
    expect(prisma.course.findFirst).not.toHaveBeenCalled();
});
