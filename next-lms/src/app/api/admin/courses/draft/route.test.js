/** @jest-environment node */
// QA round 2 F10: the draft route reads a size-capped body and hands the course
// endpoint a real request (cookies kept) carrying saveDraft.

jest.mock('../route', () => ({ POST: jest.fn(async () => Response.json({ ok: true }, { status: 201 })) }));

import { NextRequest } from 'next/server';
import { readJsonBody } from '@/lib/server/request-validation';
import { POST as createCourse } from '../route';
import { POST } from './route';

const post = (body, headers = {}) => POST(new NextRequest('http://localhost/api/admin/courses/draft', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: 'session=abc', ...headers }, body,
}));

beforeEach(() => jest.clearAllMocks());

test('delegates with saveDraft, the same cookies, and a body the capped reader can read', async () => {
    const response = await post(JSON.stringify({ title: 'คอร์ส', courseCode: 'C-1' }));
    expect(response.status).toBe(201);
    const delegated = createCourse.mock.calls[0][0];
    expect(delegated.cookies.get('session').value).toBe('abc');
    const parsed = await readJsonBody(delegated, { maxBytes: 1024 * 1024 });
    expect(parsed.response).toBeNull();
    expect(parsed.data).toEqual({ title: 'คอร์ส', courseCode: 'C-1', saveDraft: true });
});

test('a body over 1 MiB is 413 PAYLOAD_TOO_LARGE and never reaches the course endpoint', async () => {
    const response = await post(JSON.stringify({ description: 'x'.repeat(1024 * 1024 + 10) }));
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(createCourse).not.toHaveBeenCalled();
});

test.each(['{bad', '[1,2]'])('invalid JSON %s is 400 INVALID_JSON', async (raw) => {
    const response = await post(raw);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('INVALID_JSON');
    expect(createCourse).not.toHaveBeenCalled();
});
