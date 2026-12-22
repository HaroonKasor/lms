/** @jest-environment node */

jest.mock('playwright-core', () => ({
    chromium: { launch: jest.fn() },
}));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { certificate: { findUnique: jest.fn() }, certificateTemplate: { findFirst: jest.fn(), create: jest.fn() } },
}));

import zlib from 'node:zlib';
import { chromium } from 'playwright-core';
import prisma from '@/lib/prisma';
import {
    certificateVerifyUrl,
    escapeHtml,
    getCertificateRenderData,
    renderCertificatePdfFromData,
} from './pdf-renderer';
import { DEFAULT_TEMPLATE_FIELDS, saveTemplateImage, validateTemplateFields, validateTemplateInput } from './templates';

function pngChunk(type, data) {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
}

function tinyPng() {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 255, 255]))),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

test('QA round 2 F20: a PNG followed by HTML, or carrying markup, is refused', async () => {
    const png = tinyPng();
    const trailing = Buffer.concat([png, Buffer.from('<html><script>alert(1)</script></html>')]);
    await expect(saveTemplateImage(new File([trailing], 'poly.png', { type: 'image/png' }))).resolves.toBeNull();
    const headerThenHtml = Buffer.concat([png.subarray(0, 33), Buffer.from('<!doctype html><body>x</body>')]);
    await expect(saveTemplateImage(new File([headerThenHtml], 'poly2.png', { type: 'image/png' }))).resolves.toBeNull();
    const inText = Buffer.concat([png.subarray(0, 33), pngChunk('tEXt', Buffer.from('c\0<script>x</script>')), png.subarray(33)]);
    await expect(saveTemplateImage(new File([inText], 'poly3.png', { type: 'image/png' }))).resolves.toBeNull();
    const jpegThenHtml = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14), Buffer.from('<html>x</html>'), Buffer.from([0xff, 0xd9])]);
    await expect(saveTemplateImage(new File([jpegThenHtml], 'poly.jpg', { type: 'image/jpeg' }))).resolves.toBeNull();
});

test('QA round 2 F20: template image refs must be our stored uploads or bundled images', () => {
    const base = { name: 'T', fields: DEFAULT_TEMPLATE_FIELDS };
    for (const bad of ['https://evil.example/x.png', '//evil.example/x.png', 'file:///etc/passwd', 'private:certificate-templates/../../.env', '/images/../private/x.png', 'private:certificates/1-v1.pdf', 'data:image/png;base64,AAAA', '/images/x.svg']) {
        expect(validateTemplateInput({ ...base, backgroundUrl: bad }).error).toBe('backgroundUrl');
        expect(validateTemplateInput({ ...base, signatureUrl: bad }).error).toBe('signatureUrl');
    }
    expect(validateTemplateInput({ ...base, backgroundUrl: 'private:certificate-templates/0f8fad5b-d9cb-469f-a165-70867728950e.png' }).error).toBeUndefined();
    expect(validateTemplateInput({ ...base, backgroundUrl: '/images/certificate-template-achievement.png' }).error).toBeUndefined();
    expect(validateTemplateInput({ ...base, backgroundUrl: null }).data.backgroundUrl).toBeNull();
});

test('certificate templates support CRUD-shaped validation and reject invalid names or positions', () => {
    expect(validateTemplateInput({ name: 'Template', fields: DEFAULT_TEMPLATE_FIELDS }).data.name).toBe('Template');
    expect(validateTemplateInput({ name: '', fields: DEFAULT_TEMPLATE_FIELDS }).error).toBe('name');
    expect(validateTemplateFields({ ...DEFAULT_TEMPLATE_FIELDS, recipient: { x: 2, y: 0.5 } })).toBeNull();
    expect(validateTemplateInput({ name: 'Template', fields: DEFAULT_TEMPLATE_FIELDS, unknown: true }).error).toBe('unknown');
});

test('template image upload accepts real PNG/JPEG, rejects fake magic, SVG, and files over 5 MB', async () => {
    const png = tinyPng();
    await expect(saveTemplateImage(new File([png], 'one.png', { type: 'image/png' }))).resolves.toMatch(/^private:certificate-templates\//);
    // A bare signature + IHDR prefix (no CRC, no IEND) is not a PNG.
    await expect(saveTemplateImage(new File([png.subarray(0, 24)], 'cut.png', { type: 'image/png' }))).resolves.toBeNull();
    await expect(saveTemplateImage(new File([Buffer.from('not png')], 'fake.png', { type: 'image/png' }))).resolves.toBeNull();
    await expect(saveTemplateImage(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }))).resolves.toBeNull();
    await expect(saveTemplateImage(new File([Buffer.alloc(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }))).resolves.toBeNull();
});

test('certificate binding uses the default template when no course template is present', async () => {
    process.env.APP_URL = 'https://app.example.test';
    prisma.certificate.findUnique.mockResolvedValue({
        id: 2, verifyCode: 'CERT-1234567890123456789012345678901234567890123', recipientName: 'Ada',
        issuedAt: new Date('2026-01-02T00:00:00Z'), status: 'issued',
        enrollment: { courses: { title: 'Course', estimatedMinutes: 90, certificateTemplate: null, mediaCourse: { items: [] } } },
        learningPath: null,
    });
    prisma.certificateTemplate.findFirst.mockResolvedValue({ name: 'Default', fields: DEFAULT_TEMPLATE_FIELDS, version: 1 });
    const data = await getCertificateRenderData(2);
    expect(data).toEqual(expect.objectContaining({ recipient: 'Ada', course: 'Course', hours: 1.5, verifyUrl: expect.stringContaining('/verify/') }));
});

test('render data and HTML escape recipient and course names and use the QR verify URL', () => {
    process.env.APP_URL = 'https://app.example.test';
    expect(certificateVerifyUrl('A/B')).toBe('https://app.example.test/verify/A%2FB');
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
});

test('PDF renderer returns unavailable when Chromium is missing and blocks outbound requests', async () => {
    chromium.launch.mockRejectedValueOnce(new Error('missing'));
    await expect(renderCertificatePdfFromData({
        template: { fields: DEFAULT_TEMPLATE_FIELDS },
        recipient: '<script>bad</script>',
        course: 'Course',
        issuedAt: new Date().toISOString(),
        hours: 1,
        certificateNumber: 'CERT-123',
        verifyUrl: 'https://app.example.test/verify/CERT-123',
    })).rejects.toMatchObject({ code: 'PDF_UNAVAILABLE' });

    const route = jest.fn();
    const page = { route, setContent: jest.fn(), pdf: jest.fn(() => Buffer.from('pdf')) };
    const browser = { newPage: jest.fn(() => page), close: jest.fn() };
    chromium.launch.mockResolvedValueOnce(browser);
    await renderCertificatePdfFromData({
        template: { fields: DEFAULT_TEMPLATE_FIELDS },
        recipient: 'Ada',
        course: 'Course',
        issuedAt: new Date().toISOString(),
        hours: 1,
        certificateNumber: 'CERT-123',
        verifyUrl: 'https://app.example.test/verify/CERT-123',
    });
    expect(route).toHaveBeenCalledWith('**/*', expect.any(Function));
    const handler = route.mock.calls[0][1];
    const outbound = { request: () => ({ url: () => 'https://evil.example.test' }), abort: jest.fn(), continue: jest.fn() };
    handler(outbound);
    expect(outbound.abort).toHaveBeenCalled();
});
