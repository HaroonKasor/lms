/** @jest-environment node */
import { ReadableStream } from 'node:stream/web';
import { adminMediaError } from '@/app/api/admin/media/errors';
import { dateOrNull, idFrom, json } from './http';

test.each(['declared', 'streamed'])('oversized %s JSON uses the payload error code', async (kind) => {
  const request = new Request('http://localhost/api/admin/media/items', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(kind === 'declared' ? { 'content-length': '65537' } : {}) },
    body: kind === 'declared' ? '{}' : new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.alloc(32768));
        controller.enqueue(Buffer.alloc(32769));
        controller.close();
      },
    }),
    duplex: 'half',
  });
  try {
    await json(request);
    throw new Error('Expected oversized JSON to be rejected');
  } catch (error) {
    expect(error).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
    const response = adminMediaError(error);
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด' } });
  }
});

test.each([[idFrom, 'INVALID_ID'], [dateOrNull, 'INVALID_DATE']])('%p checks the type before coercion', (parse, code) => {
  for (const input of [[], [1], true, false, { valueOf: null, toString: null }]) {
    expect(() => parse(input)).toThrow(expect.objectContaining({ code, status: 400 }));
  }
});
