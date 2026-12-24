/** @jest-environment node */

jest.mock('node:fs/promises', () => ({
    readFile: jest.fn(),
    mkdir: jest.fn(),
    writeFile: jest.fn(),
    rename: jest.fn(),
    rm: jest.fn(async () => undefined),
}));
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { certificate: { findUnique: jest.fn(), update: jest.fn() } },
}));
jest.mock('@/lib/certificates/templates', () => ({
    DEFAULT_TEMPLATE_DATA: { version: 2, fields: {} },
    ensureDefaultCertificateTemplate: jest.fn(),
}));

import fs from 'node:fs/promises';
import prisma from '@/lib/prisma';
import { renderCertificatePdf } from './pdf-renderer';

const originalAppUrl = process.env.APP_URL;
beforeAll(() => { process.env.APP_URL = 'http://localhost:3000'; });
afterAll(() => {
    if (originalAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalAppUrl;
});

beforeEach(() => {
    jest.clearAllMocks();
    prisma.certificate.findUnique.mockResolvedValue({
        id: 4, status: 'issued', verifyCode: 'CERT-123',
        issuedAt: new Date('2026-01-01T00:00:00Z'), recipientName: 'Ada',
        enrollment: { courses: { title: 'Course', estimatedMinutes: 60, certificateTemplate: { version: 2, fields: {} }, mediaCourse: { items: [] } } },
        learningPath: null,
    });
    prisma.certificate.update.mockResolvedValue({});
});

test('certificate PDF cache is hit on a second render', async () => {
    fs.readFile.mockRejectedValueOnce(Object.assign(new Error('miss'), { code: 'ENOENT' })).mockResolvedValueOnce(Buffer.from('cached-pdf'));
    await expect(renderCertificatePdf(4, { render: jest.fn(() => Promise.resolve(Buffer.from('pdf'))) })).resolves.toEqual(Buffer.from('pdf'));
    await expect(renderCertificatePdf(4)).resolves.toEqual(Buffer.from('cached-pdf'));
    expect(fs.readFile).toHaveBeenCalledTimes(2);
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
});

test('certificate PDF cache removes the temporary file if rename fails', async () => {
    const failure = Object.assign(new Error('rename failed'), { code: 'EACCES' });
    fs.readFile.mockRejectedValueOnce(Object.assign(new Error('miss'), { code: 'ENOENT' }));
    fs.rename.mockRejectedValueOnce(failure);

    await expect(renderCertificatePdf(4, { render: async () => Buffer.from('pdf') })).rejects.toBe(failure);

    const [temporary] = fs.writeFile.mock.calls[0];
    expect(temporary).toMatch(/\.tmp$/);
    expect(fs.rename).toHaveBeenCalledWith(temporary, expect.stringMatching(/4-v2\.pdf$/));
    expect(fs.rm).toHaveBeenCalledWith(temporary, { force: true });
    expect(prisma.certificate.update).not.toHaveBeenCalled();
});
