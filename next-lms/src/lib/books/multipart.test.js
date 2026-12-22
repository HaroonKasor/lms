import fs from 'fs';
import { ReadableStream } from 'stream/web';
import { parseMultipartFiles } from './multipart';

function requestFor(parts, boundary = 'boundary-test', chunkSize = 7) {
  const bytes = Buffer.concat(parts.flatMap(({ name, bytes, type = 'application/octet-stream' }) => [Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="x"\r\nContent-Type: ${type}\r\n\r\n`), Buffer.from(bytes), Buffer.from('\r\n')]).concat([Buffer.from(`--${boundary}--\r\n`)]));
  let offset = 0;
  const stream = new ReadableStream({ pull(controller) { if (offset >= bytes.length) return controller.close(); controller.enqueue(bytes.subarray(offset, offset += chunkSize)); } });
  return { headers: { get: (name) => String(name).toLowerCase() === 'content-type' ? `multipart/form-data; boundary=${boundary}` : null }, body: stream };
}

test('multipart parser writes file parts without buffering the request body', async () => {
  const parsed = await parseMultipartFiles(requestFor([{ name: 'pdf', bytes: '%PDF-1.4\n<< /Type /Page >>' }, { name: 'cover', bytes: [0xff, 0xd8, 0xff, 0x00] }]), { parts: { pdf: { maxBytes: 1000 }, cover: { maxBytes: 1000 } }, maxBodyBytes: 3000 });
  try {
    expect(parsed.uploads.pdf.size).toBeGreaterThan(10);
    expect(fs.readFileSync(parsed.uploads.pdf.tempPath).subarray(0, 5).toString()).toBe('%PDF-');
    expect(parsed.uploads.cover.head.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  } finally { await parsed.cleanup(); }
});

test('multipart parser rejects an oversized body while streaming', async () => {
  await expect(parseMultipartFiles(requestFor([{ name: 'image', bytes: Buffer.alloc(32) }]), { parts: { image: { maxBytes: 10 } }, maxBodyBytes: 5000 })).rejects.toMatchObject({ code: 'UPLOAD_TOO_LARGE', status: 413 });
});
