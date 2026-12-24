/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() } } }));
jest.mock('@/lib/server/session-revocation', () => ({ isSessionRevoked: jest.fn() }));
jest.mock('@/lib/server/enrollment-email-reminders', () => ({ triggerEnrollmentExpiryReminderSweep: jest.fn(async () => {}) }));

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import { isSessionRevoked } from '@/lib/server/session-revocation';
import { POST } from './route';

const HOST = 'learn.example.test';
const SCOPES = [null, HOST, '.' + HOST, 'example.test', '.example.test'];

beforeEach(() => {
    jest.replaceProperty(process, 'env', {
        ...process.env, NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://' + HOST,
        SESSION_SECRET: 'phase7-touch-fixture-for-cookie-scope-tests',
    });
    prisma.user.findUnique.mockResolvedValue({ status: 'active', tokenVersion: 1 });
    isSessionRevoked.mockResolvedValue(false);
});

afterEach(() => jest.restoreAllMocks());

function request(cookie) {
    return new NextRequest('https://' + HOST + '/api/auth/touch', {
        method: 'POST', headers: { host: HOST, cookie },
    });
}

function expectClears(cookies, name) {
    const clears = cookies.filter((cookie) => cookie.startsWith(name + '=;'));
    expect(clears.map((cookie) => /; Domain=([^;]+)/.exec(cookie)?.[1] ?? null)).toEqual(SCOPES);
    expect(clears.every((cookie) => /Max-Age=0/.test(cookie) && /; Secure/.test(cookie))).toBe(true);
}

test('touch renews the host-only session and clears all logout marker scopes', async () => {
    const token = await createSessionToken({ uid: 7, tv: 1, rm: 1 });
    const response = await POST(request('lms_session=' + token));
    expect(response.status).toBe(200);
    const cookies = response.headers.getSetCookie();
    const [session, ...clears] = cookies;
    expect(cookies.length).toBe(6);
    expect(session.startsWith('lms_session=') && !session.includes('; Domain=') && /; Secure/.test(session)).toBe(true);
    expect(await verifySessionToken(session.split(';')[0].slice('lms_session='.length))).toMatchObject({ uid: 7, tv: 1 });
    expectClears(clears, 'lms_logged_out');
});

test('touch clears all session cookie scopes after logout or revocation', async () => {
    const token = await createSessionToken({ uid: 7, tv: 1 });
    isSessionRevoked.mockResolvedValue(true);
    for (const cookie of ['lms_logged_out=1', 'lms_session=' + token]) {
        const response = await POST(request(cookie));
        expect(response.status).toBe(401);
        expectClears(response.headers.getSetCookie(), 'lms_session');
    }
});
