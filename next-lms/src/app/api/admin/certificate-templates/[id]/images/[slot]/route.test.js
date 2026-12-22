/** @jest-environment node */

jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { certificateTemplate: { findUnique: jest.fn() } } }));
jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));

import fs from 'node:fs/promises';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { GET } from './route';

beforeEach(() => {
    jest.clearAllMocks();
    requireSession.mockResolvedValue({ session: { uid: 99, isAdmin: true }, response: null });
    prisma.certificateTemplate.findUnique.mockResolvedValue({ id: 4, createdById: 7, backgroundUrl: 'private:certificate-templates/123e4567-e89b-12d3-a456-426614174000.png', signatureUrl: null });
    fs.readFile.mockResolvedValue(Buffer.from('png'));
});

test('an administrator other than the creator may retrieve a private template image', async () => {
    const response = await GET(new Request('http://localhost/api/admin/certificate-templates/4/images/background'), { params: Promise.resolve({ id: '4', slot: 'background' }) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
});

test('non-admin sessions remain denied before any template lookup', async () => {
    requireSession.mockResolvedValue({ session: null, response: new Response(null, { status: 403 }) });
    expect((await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: '4', slot: 'background' }) })).status).toBe(403);
    expect(prisma.certificateTemplate.findUnique).not.toHaveBeenCalled();
});
