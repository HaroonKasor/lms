/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ReadableStream } from 'node:stream/web';
import { writeMp4Upload } from './storage';

const MP4 = Buffer.from('\0\0\0\x18ftypisomexample-file', 'latin1');
const CONTENT_TYPE = 'multipart/form-data; boundary=upload-test';
const HEADERS = '--upload-test\r\nContent-Disposition: form-data; name="file"; filename="video.mp4"\r\nContent-Type: video/mp4\r\n\r\n';
let root;
let previousRoot;

beforeEach(async () => {
  previousRoot = process.env.MEDIA_STORAGE_DIR;
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'goskillup-media-test-'));
  process.env.MEDIA_STORAGE_DIR = root;
});

afterEach(async () => {
  jest.restoreAllMocks();
  if (previousRoot === undefined) delete process.env.MEDIA_STORAGE_DIR;
  else process.env.MEDIA_STORAGE_DIR = previousRoot;
  await fs.promises.rm(root, { recursive: true, force: true });
});

function bodyFor(bytes, chunkSize = bytes.length) {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) controller.close();
      else controller.enqueue(bytes.subarray(offset, offset += chunkSize));
    },
  });
}

test('stores just the MP4 with headers and boundaries split across chunks', async () => {
  const bytes = Buffer.concat([Buffer.from(HEADERS), MP4, Buffer.from('\r\n--upload-test--\r\nignored epilogue')]);
  const saved = await writeMp4Upload({ body: bodyFor(bytes, 1), contentType: CONTENT_TYPE });
  expect(saved).toMatchObject({ mimeType: 'video/mp4', sizeBytes: MP4.length });
  expect(await fs.promises.readFile(path.join(root, saved.filePath))).toEqual(MP4);
});

test.each(['', '\r\n--upload-test', '\r\n--upload-test-', '\r\n--upload-test--\r', '\r\n--upload-test--invalid', '\r\n--upload-test\r\n'])(
  'rejects an incomplete or invalid multipart ending %j and removes the file', async (suffix) => {
    const bytes = Buffer.concat([Buffer.from(HEADERS), MP4, Buffer.from(suffix)]);
    await expect(writeMp4Upload({ body: bodyFor(bytes, 7), contentType: CONTENT_TYPE }))
      .rejects.toMatchObject({ code: 'INVALID_UPLOAD', status: 400 });
    expect(await fs.promises.readdir(root)).toEqual([]);
  },
);

test('rejects an oversized header in a single chunk', async () => {
  const bytes = Buffer.concat([
    Buffer.from(HEADERS.replace('\r\n\r\n', '\r\nX-Extra: ' + 'x'.repeat(32 * 1024) + '\r\n\r\n')),
    MP4, Buffer.from('\r\n--upload-test--'),
  ]);
  await expect(writeMp4Upload({ body: bodyFor(bytes), contentType: CONTENT_TYPE }))
    .rejects.toMatchObject({ code: 'INVALID_UPLOAD', status: 400 });
  expect(await fs.promises.readdir(root)).toEqual([]);
});

test.each(['video/mp4', CONTENT_TYPE])('a disk write failure during %s cancels the request and removes the partial file', async (contentType) => {
  const originalCreate = fs.createWriteStream;
  let writes = 0;
  let written = 0;
  let controller;
  const cancel = jest.fn();
  const body = new ReadableStream({ start(source) { controller = source; }, cancel });
  jest.spyOn(fs, 'createWriteStream').mockImplementation((filename, options) => originalCreate(filename, {
    ...options,
    fs: {
      open: fs.open,
      close: fs.close,
      write(fd, buffer, offset, length, position, callback) {
        writes += 1;
        if (writes > 1) return callback(Object.assign(new Error('disk full'), { code: 'ENOSPC' }), 0);
        fs.write(fd, buffer, offset, length, position, (error, count) => {
          written = count;
          callback(error, count);
          controller.enqueue(Buffer.alloc(64 * 1024));
        });
      },
    },
  }));
  controller.enqueue(Buffer.concat([Buffer.from(contentType === CONTENT_TYPE ? HEADERS : ''), MP4, Buffer.alloc(64 * 1024)]));
  await expect(writeMp4Upload({ body, contentType })).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
  expect(written).toBeGreaterThan(0);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(await fs.promises.readdir(root)).toEqual([]);
});

test('stores the verified raw MP4 with the canonical MIME type', async () => {
  const saved = await writeMp4Upload({ body: bodyFor(MP4), contentType: 'video/' + 'x'.repeat(160) });
  expect(saved).toMatchObject({ mimeType: 'video/mp4', sizeBytes: MP4.length });
});
