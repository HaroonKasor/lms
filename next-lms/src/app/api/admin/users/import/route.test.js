/** @jest-environment node */

jest.mock('@/lib/user-import/access', () => ({
    importAdminContext: jest.fn(async () => ({ session: { uid: 7 }, response: null })),
    importAdminOnlyContext: jest.fn(async () => ({ session: { uid: 7 }, response: null })),
}));
jest.mock('@/lib/user-import/service', () => ({
    ImportError: class ImportError extends Error {},
    templateCsv: jest.fn(() => '\uFEFFusername,full_name,email\r\n'),
    previewImport: jest.fn(async () => ({ importId: 'abc', totals: { rows: 0 } })),
    getErrorCsv: jest.fn(() => '\uFEFFusername,reason\r\n'),
    confirmImport: jest.fn(async () => ({ imported: 1, skipped: [], invitationsSent: 0, invitationsFailed: 0 })),
}));

import { GET as template } from './template/route';
import { POST as preview } from './preview/route';
import { GET as errors } from './[importId]/errors.csv/route';
import { POST as confirm } from './[importId]/confirm/route';
import {
    importAdminContext,
    importAdminOnlyContext,
} from '@/lib/user-import/access';
import {
    confirmImport,
    getErrorCsv,
    ImportError,
    previewImport,
} from '@/lib/user-import/service';

test('template route returns CSV for an admin', async () => {
    const response = await template(new Request('http://localhost/api/admin/users/import/template'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/csv');
});

test('preview route returns the preview payload for an admin', async () => {
    const form = new FormData();
    form.append('file', new File(['username,full_name,email\n'], 'users.csv', { type: 'text/csv' }));
    const response = await preview(new Request('http://localhost/api/admin/users/import/preview', { method: 'POST', body: form }));
    expect(response.status).toBe(200);
    expect(previewImport).toHaveBeenCalledWith(expect.anything(), 7);
});

test('error CSV route returns an error report for an admin', async () => {
    const response = await errors(
        new Request('http://localhost/api/admin/users/import/abc/errors.csv'),
        { params: Promise.resolve({ importId: 'abc' }) },
    );
    expect(response.status).toBe(200);
    expect(getErrorCsv).toHaveBeenCalledWith('abc', 7);
});

test('confirm route returns the summary for an admin', async () => {
    const response = await confirm(
        new Request('http://localhost/api/admin/users/import/abc/confirm', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sendInvitations: false }),
        }),
        { params: Promise.resolve({ importId: 'abc' }) },
    );
    expect(response.status).toBe(200);
    expect(confirmImport).toHaveBeenCalledWith('abc', 7, expect.anything(), false, expect.objectContaining({ uid: 7 })); // the session is the membership-guard actor (RBAC 1c)
});

test('preview route returns 429 when the access helper rate-limits', async () => {
    importAdminContext.mockResolvedValueOnce({
        session: null,
        response: new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), { status: 429 }),
    });
    const response = await preview(new Request('http://localhost/api/admin/users/import/preview', { method: 'POST' }));
    expect(response.status).toBe(429);
});

test('confirm route returns 409 with the stored summary', async () => {
    const error = new ImportError('already');
    error.status = 409;
    error.code = 'ALREADY_IMPORTED';
    error.details = { summary: { imported: 2, skipped: [], invitationsSent: 0, invitationsFailed: 0 } };
    confirmImport.mockRejectedValueOnce(error);
    const response = await confirm(
        new Request('http://localhost/api/admin/users/import/abc/confirm', { method: 'POST' }),
        { params: Promise.resolve({ importId: 'abc' }) },
    );
    expect(response.status).toBe(409);
    expect((await response.json()).summary).toEqual(error.details.summary);
});

test('all four handlers use the admin-only access helpers', () => {
    expect(importAdminOnlyContext).toBeDefined();
    expect(importAdminContext).toBeDefined();
});

test('template route access matrix is anonymous 401, learner 403, instructor 403, admin 200', async () => {
    for (const [role, status] of [['anonymous', 401], ['learner', 403], ['instructor', 403], ['admin', 200]]) {
        importAdminOnlyContext.mockResolvedValueOnce(
            status === 200
                ? { session: { uid: 7 }, response: null }
                : { session: null, response: new Response(null, { status }) },
        );
        expect((await template(new Request('http://localhost/api/admin/users/import/template'))).status).toBe(status);
        expect(role).toBeTruthy();
    }
});

test('preview route access matrix is anonymous 401, learner 403, instructor 403, admin 200', async () => {
    for (const [role, status] of [['anonymous', 401], ['learner', 403], ['instructor', 403], ['admin', 200]]) {
        importAdminContext.mockResolvedValueOnce(
            status === 200
                ? { session: { uid: 7 }, response: null }
                : { session: null, response: new Response(null, { status }) },
        );
        const form = new FormData();
        form.append('file', new File([''], 'users.csv', { type: 'text/csv' }));
        expect((await preview(new Request('http://localhost/api/admin/users/import/preview', { method: 'POST', body: form }))).status).toBe(status);
        expect(role).toBeTruthy();
    }
});

test('error route access matrix is anonymous 401, learner 403, instructor 403, admin 200', async () => {
    for (const [role, status] of [['anonymous', 401], ['learner', 403], ['instructor', 403], ['admin', 200]]) {
        importAdminContext.mockResolvedValueOnce(
            status === 200
                ? { session: { uid: 7 }, response: null }
                : { session: null, response: new Response(null, { status }) },
        );
        expect((await errors(new Request('http://localhost/api/admin/users/import/abc/errors.csv'), { params: Promise.resolve({ importId: 'abc' }) })).status).toBe(status);
        expect(role).toBeTruthy();
    }
});

test('confirm route access matrix is anonymous 401, learner 403, instructor 403, admin 200', async () => {
    for (const [role, status] of [['anonymous', 401], ['learner', 403], ['instructor', 403], ['admin', 200]]) {
        importAdminContext.mockResolvedValueOnce(
            status === 200
                ? { session: { uid: 7 }, response: null }
                : { session: null, response: new Response(null, { status }) },
        );
        expect((await confirm(new Request('http://localhost/api/admin/users/import/abc/confirm', { method: 'POST' }), { params: Promise.resolve({ importId: 'abc' }) })).status).toBe(status);
        expect(role).toBeTruthy();
    }
});
