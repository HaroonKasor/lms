/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { bookProgress: { upsert: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn(async () => ({ session: { uid: 7 } })) }));
jest.mock('@/lib/books/service', () => ({
    readableBook: jest.fn(async () => ({ id: 5, pageCount: 10 })),
    page: jest.fn((value) => value),
}));

import prisma from '@/lib/prisma';
import { PUT } from './route';

test.each([
    { code: 'P2024' },
    { code: 'P2028', message: 'Transaction expired' },
])('book progress replies 503 for database unavailability (%j)', async (error) => {
    prisma.bookProgress.upsert.mockRejectedValueOnce(error);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await PUT(new Request('http://localhost/api/books/5/progress', {
            method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: 2 }),
        }), { params: Promise.resolve({ id: '5' }) });
        expect(response.status).toBe(503);
        expect(response.headers.get('Retry-After')).toBe('1');
        expect((await response.json()).error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
        log.mockRestore();
    }
});
