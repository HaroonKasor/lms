/** @jest-environment node */
// QA round 2 public-route regressions: F12 (category cap), F13 (literal LIKE), F21 (contact CR/LF).

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: { helpArticle: { findMany: jest.fn(async () => []) }, contactMessage: { create: jest.fn(async () => ({ id: 1 })) } },
}));
jest.mock('@/lib/server/auth', () => ({ getRequestIp: jest.fn(() => '127.0.0.1') }));
jest.mock('@/lib/server/rate-limit', () => ({ takeRateLimitToken: jest.fn(() => ({ allowed: true })) }));
jest.mock('@/lib/server/help-rate-limit', () => ({ limitHelp: jest.fn(() => null) }));
jest.mock('@/lib/server/mailer', () => ({ hasMailConfig: jest.fn(() => false), sendContactFormEmail: jest.fn() }));
jest.mock('@/lib/server/public-catalogue', () => ({ listPublicCourses: jest.fn(async () => []), toCourseCard: jest.fn((course) => course) }));

import prisma from '@/lib/prisma';
import { listPublicCourses } from '@/lib/server/public-catalogue';
import { GET as catalog } from './catalog/courses/route';
import { GET as helpSearch } from './help/search/route';
import { POST as contact } from './contact/route';

beforeEach(() => jest.clearAllMocks());

describe('F12 catalogue category cap', () => {
    const list = (n) => Array.from({ length: n }, (_, i) => `c${i + 1}`).join(',');

    test.each([
        [`category=${list(21)}`],
        [`categories=${list(21)}`],
        [`category=${list(11)}&category=${list(10)}`],
    ])('%s (more than 20) is 400 INVALID_QUERY', async (query) => {
        const response = await catalog(new Request(`http://localhost/api/catalog/courses?${query}`));
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe('INVALID_QUERY');
        expect(listPublicCourses).not.toHaveBeenCalled();
    });

    test('exactly 20 is accepted', async () => {
        const response = await catalog(new Request(`http://localhost/api/catalog/courses?category=${list(20)}`));
        expect(response.status).toBe(200);
    });
});

describe('F13 help search treats % and _ literally', () => {
    test('wildcards reach Prisma escaped', async () => {
        await helpSearch(new Request(`http://localhost/api/help/search?q=${encodeURIComponent('50%_x')}`));
        const where = prisma.helpArticle.findMany.mock.calls[0][0].where;
        expect(where.OR).toEqual([{ title: { contains: '50\\%\\_x' } }, { body: { contains: '50\\%\\_x' } }]);
    });
});

describe('F21 contact name / subject reject CR/LF', () => {
    const post = (body) => contact(new Request('http://localhost/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    const valid = { topic: 'general', name: 'สมชาย', email: 'a@example.test', subject: 'สอบถาม', message: 'ข้อความทดสอบ' };

    test.each([
        [{ name: 'Eve\r\nBcc: victim@example.test' }, 'INVALID_NAME'],
        [{ name: 'Eve\nX' }, 'INVALID_NAME'],
        [{ fullName: 'Eve\rX', name: undefined }, 'INVALID_NAME'],
        [{ subject: 'Hi\r\nBcc: victim@example.test' }, 'INVALID_SUBJECT'],
    ])('%j is 400 %s and nothing is stored', async (patch, code) => {
        const response = await post({ ...valid, ...patch });
        expect(response.status).toBe(400);
        expect((await response.json()).error.code).toBe(code);
        expect(prisma.contactMessage.create).not.toHaveBeenCalled();
    });

    test('F10: a 6 MB anonymous body is 413 PAYLOAD_TOO_LARGE, not 400', async () => {
        const response = await post({ ...valid, message: 'x'.repeat(6 * 1024 * 1024) });
        expect(response.status).toBe(413);
        expect((await response.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
        expect(prisma.contactMessage.create).not.toHaveBeenCalled();
    });

    test('a normal message is still accepted', async () => {
        const response = await post(valid);
        expect(response.status).toBeLessThan(300);
        expect(prisma.contactMessage.create).toHaveBeenCalledTimes(1);
    });
});
