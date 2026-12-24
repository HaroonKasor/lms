import fs from 'fs';
import path from 'path';
import { ReadableStream } from 'stream/web';
import { parseMultipartFiles } from './multipart';
import { installBookStorageFixture } from './test-storage.helper';

const storageRoot = installBookStorageFixture();

function requestFor(parts, boundary = 'boundary-test', chunkSize = 7, epilogue = Buffer.alloc(0)) {
  const bytes = Buffer.concat(parts.flatMap(({ name, bytes, type = 'application/octet-stream', extraHeaders = '' }) => [Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="x"\r\nContent-Type: ${type}\r\n${extraHeaders}\r\n`), Buffer.from(bytes), Buffer.from('\r\n')]).concat([Buffer.from(`--${boundary}--\r\n`), epilogue]));
  let offset = 0;
  const stream = new ReadableStream({ pull(controller) { if (offset >= bytes.length) return controller.close(); controller.enqueue(bytes.subarray(offset, offset += chunkSize)); } });
  return { headers: { get: (name) => String(name).toLowerCase() === 'content-type' ? `multipart/form-data; boundary=${boundary}` : null }, body: stream };
}

test('multipart parser writes file parts without buffering the request body', async () => {
  const parsed = await parseMultipartFiles(requestFor([{ name: 'pdf', bytes: '%PDF-1.4\n<< /Type /Page >>' }, { name: 'cover', bytes: [0xff, 0xd8, 0xff, 0x00] }]), { parts: { pdf: { maxBytes: 1000 }, cover: { maxBytes: 1000 } }, maxBodyBytes: 3000 });
  try {
    expect(path.dirname(path.dirname(parsed.uploads.pdf.tempPath))).toBe(storageRoot());
    expect(parsed.uploads.pdf.size).toBeGreaterThan(10);
    expect(fs.readFileSync(parsed.uploads.pdf.tempPath).subarray(0, 5).toString()).toBe('%PDF-');
    expect(parsed.uploads.cover.head.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  } finally { await Promise.all([parsed.cleanup(), parsed.cleanup()]); }
  expect(await fs.promises.readdir(storageRoot())).toEqual([]);
});

test('multipart parser closes an oversized upload before removing its temporary file', async () => {
  const originalCreateWriteStream = fs.createWriteStream;
  let closeEmitted = false;
  const createWriteStream = jest.spyOn(fs, 'createWriteStream').mockImplementation((...args) => {
    const stream = originalCreateWriteStream(...args);
    stream.on('error', () => {});
    stream.once('close', () => { closeEmitted = true; });
    return stream;
  });
  const originalUnlink = fs.promises.unlink;
  const closedBeforeUnlink = [];
  const unlink = jest.spyOn(fs.promises, 'unlink').mockImplementation((tempPath) => {
    closedBeforeUnlink.push(closeEmitted);
    return originalUnlink(tempPath);
  });
  try {
    await expect(parseMultipartFiles(requestFor([{ name: 'image', bytes: Buffer.alloc(32) }]), { parts: { image: { maxBytes: 10 } }, maxBodyBytes: 5000 })).rejects.toMatchObject({ code: 'UPLOAD_TOO_LARGE', status: 413 });
    expect(closedBeforeUnlink).toEqual([true]);
    expect(await fs.promises.readdir(storageRoot())).toEqual([]);
  } finally {
    const stream = createWriteStream.mock.results[0]?.value;
    createWriteStream.mockRestore();
    unlink.mockRestore();
    // Ensure the regression test itself can clean up even on the old parser.
    if (stream && !stream.closed) {
      const closed = new Promise((resolve) => stream.once('close', resolve));
      stream.destroy();
      await closed;
    }
  }
});

test('multipart parser preserves its rejection when removing temporary files fails', async () => {
  const unlink = jest.spyOn(fs.promises, 'unlink').mockRejectedValue(new Error('unlink failed'));
  const rmdir = jest.spyOn(fs.promises, 'rmdir').mockRejectedValue(new Error('rmdir failed'));
  try {
    await expect(parseMultipartFiles(requestFor([{ name: 'image', bytes: Buffer.alloc(32) }]), { parts: { image: { maxBytes: 10 } }, maxBodyBytes: 5000 })).rejects.toMatchObject({ code: 'UPLOAD_TOO_LARGE', status: 413 });
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(rmdir).toHaveBeenCalledTimes(1);
  } finally {
    unlink.mockRestore();
    rmdir.mockRestore();
  }
});

test.each([32 * 1024, 1024])('caps each part header with %i-byte chunks', async (chunkSize) => {
  const request = requestFor([
    { name: 'pdf', bytes: '%PDF-1.4' },
    { name: 'cover', bytes: 'cover', extraHeaders: 'X-Extra: ' + 'x'.repeat(16 * 1024) + '\r\n' },
  ], 'boundary-test', chunkSize);
  await expect(parseMultipartFiles(request, { parts: { pdf: { maxBytes: 100 }, cover: { maxBytes: 100 } }, maxBodyBytes: 32 * 1024 }))
    .rejects.toMatchObject({ code: 'INVALID_MULTIPART', status: 400, message: 'ส่วนหัวอัปโหลดมีขนาดใหญ่เกินกำหนด' });
  expect(await fs.promises.readdir(storageRoot())).toEqual([]);
});

test('discards epilogue chunks while continuing to enforce the total body cap', async () => {
  const parts = [{ name: 'pdf', bytes: '%PDF-1.4' }];
  const epilogue = Buffer.alloc(64 * 1024, 0x7a);
  const options = { parts: { pdf: { maxBytes: 100 } }, maxBodyBytes: 128 * 1024 };
  const request = requestFor(parts, 'boundary-test', 1024, epilogue);
  const concat = jest.spyOn(Buffer, 'concat');
  let largestConcat;
  try {
    const parsed = await parseMultipartFiles(request, options);
    await parsed.cleanup();
    largestConcat = Math.max(...concat.mock.results.map(({ value }) => value?.length || 0));
  } finally {
    concat.mockRestore();
  }
  expect(largestConcat).toBeLessThanOrEqual(2048);
  await expect(parseMultipartFiles(requestFor(parts, 'boundary-test', 1024, epilogue), { ...options, maxBodyBytes: 32 * 1024 }))
    .rejects.toMatchObject({ code: 'UPLOAD_TOO_LARGE', status: 413 });
  expect(await fs.promises.readdir(storageRoot())).toEqual([]);
});

test('rejects an inherited multipart rule without creating a file', async () => {
  const parts = Object.create({ unexpected: { maxBytes: 100 } });
  const request = requestFor([{ name: 'unexpected', bytes: 'fixture' }]);
  await expect(parseMultipartFiles(request, { parts, maxBodyBytes: 1024 }))
    .rejects.toMatchObject({ code: 'INVALID_MULTIPART', status: 400 });
  expect(await fs.promises.readdir(storageRoot())).toEqual([]);
});
