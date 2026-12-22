/** @jest-environment node */
// Security review H1: an image upload is typed by its magic bytes only, stored
// with the sniffed extension, and served with nosniff + a sandbox CSP. SVG is
// never stored or served.
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 3, role: 'instructor' }, response: null })) }));
jest.mock('@/lib/server/request-validation', () => ({ readMultipartForm: jest.fn() }));
jest.mock('fs', () => ({ mkdirSync: jest.fn(), writeFileSync: jest.fn(), existsSync: jest.fn(), readFileSync: jest.fn() }));

import fs from 'fs';
import path from 'path';
import { readMultipartForm } from '@/lib/server/request-validation';
import { GET, POST } from './route';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1]);
const WEBP = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
const GIF = Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000\u0000', 'latin1');

const upload = (bytes, { name = 'x.png', type = 'image/png' } = {}) => {
    const file = { name, type, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
    readMultipartForm.mockResolvedValueOnce({ form: { get: () => file } });
    return POST(new Request('http://localhost/api/uploads/image', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: 'x' }));
};
const getFile = (name) => {
    const request = new Request(`http://localhost/api/uploads/image?file=${encodeURIComponent(name)}`);
    request.nextUrl = new URL(request.url);
    return GET(request);
};

beforeEach(() => jest.clearAllMocks());

test.each([[PNG, '.png'], [JPEG, '.jpg'], [WEBP, '.webp']])('a real image is stored with the extension of its bytes (%#)', async (bytes, ext) => {
    // The client claims an SVG name and another type: both are ignored.
    const response = await upload(bytes, { name: 'evil.svg', type: 'image/svg+xml' });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.fileName.endsWith(ext)).toBe(true);
    expect(body.url).toBe(`/api/uploads/image?file=${encodeURIComponent(body.fileName)}`);
    expect(body).not.toHaveProperty('legacyUrl');
    expect(path.basename(fs.writeFileSync.mock.calls[0][0])).toBe(body.fileName);
});

test.each([['an SVG named .png sent as image/png', SVG, 'qa-sec-probe.png', 'image/png'], ['an SVG', SVG, 'qa-sec-probe.svg', 'image/svg+xml'], ['a GIF', GIF, 'a.gif', 'image/gif'], ['HTML', Buffer.from('<html><script>alert(1)</script>'), 'a.jpg', 'image/jpeg']])('%s is refused with 400 IMAGE_CONTENT and nothing is written', async (_label, bytes, name, type) => {
    const response = await upload(bytes, { name, type });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('IMAGE_CONTENT');
    expect(fs.writeFileSync).not.toHaveBeenCalled();
});

test('a stored image is served with the sniffed type, nosniff and a sandbox CSP', async () => {
    fs.existsSync.mockReturnValue(true);
    fs.readFileSync.mockReturnValue(JPEG);
    const response = await getFile('1-abc.png'); // the extension lies; the bytes decide
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('content-disposition')).toBe('inline; filename="1-abc.png"');
});

test('an SVG (or any non-image bytes) is never served as stored content', async () => {
    fs.existsSync.mockReturnValue(true);
    fs.readFileSync.mockImplementation((file) => (String(file).endsWith('course.png') ? PNG : SVG));
    for (const name of ['1794653293582-probe.svg', '1-disguised.png']) {
        const response = await getFile(name);
        expect(response.headers.get('content-type')).toBe('image/png'); // the static course fallback
        expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    }
    // The .svg name was not even looked up among the uploads.
    expect(fs.readFileSync.mock.calls.every(([file]) => !String(file).includes('probe.svg'))).toBe(true);
});

test('path traversal never reads outside the upload roots; odd names are 400', async () => {
    fs.existsSync.mockReturnValue(true);
    fs.readFileSync.mockReturnValue(PNG);
    for (const name of ['../../.env.local', '../../../etc/passwd']) await getFile(name);
    expect(fs.readFileSync.mock.calls.every(([file]) => /course\.png$/.test(String(file)))).toBe(true);
    for (const name of ['a b.png', '', '%00.png']) expect((await getFile(name)).status).toBe(400);
});
