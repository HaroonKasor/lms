import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { bookError } from './errors';
import { getBookStorageDir } from './storage';

const HEADER_LIMIT = 16 * 1024;
const HEADER_END = Buffer.from('\r\n\r\n');

function boundaryFrom(request) {
  const value = String(request.headers.get('content-type') || '');
  const match = /^multipart\/form-data\s*;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(value);
  const boundary = match?.[1] || match?.[2];
  if (!boundary || boundary.length > 200 || /[\r\n]/.test(boundary)) throw bookError('INVALID_MULTIPART', 'รูปแบบการอัปโหลดไม่ถูกต้อง');
  return Buffer.from(`--${boundary}`);
}

function partName(headers) {
  const disposition = headers['content-disposition'];
  const match = /(?:^|;)\s*name="([^"]+)"/i.exec(disposition || '');
  return match?.[1] || null;
}

// The client's file name, for display only (never used as a storage name):
// RFC 7578 filename*=UTF-8''... or filename="..." (browsers send UTF-8 bytes).
function partFilename(headers) {
  const disposition = String(headers['content-disposition'] || '');
  const star = /(?:^|;)\s*filename\*=([^;]+)/i.exec(disposition);
  if (star) {
    const value = star[1].trim().replace(/^"|"$/g, '');
    const encoded = /^utf-8''(.*)$/i.exec(value);
    try { return decodeURIComponent(encoded ? encoded[1] : value); } catch { /* fall back to filename= */ }
  }
  const plain = /(?:^|;)\s*filename="([^"]*)"/i.exec(disposition);
  return plain ? Buffer.from(plain[1], 'latin1').toString('utf8') : null;
}

function headersFrom(value) {
  const headers = {};
  for (const line of value.toString('latin1').split('\r\n')) {
    const split = line.indexOf(':');
    if (split > 0) headers[line.slice(0, split).toLowerCase()] = line.slice(split + 1).trim();
  }
  return headers;
}

async function write(stream, chunk) {
  if (!chunk.length) return;
  // Wait for the write callback so disk errors reach the parser immediately.
  await new Promise((resolve, reject) => {
    stream.write(chunk, (error) => error ? reject(error) : resolve());
  });
}

/**
 * Minimal multipart boundary parser for binary uploads. It retains at most the
 * delimiter plus headers in memory; file bytes are written as they arrive.
 */
export async function parseMultipartFiles(request, { parts, maxBodyBytes }) {
  if (!request.body) throw bookError('INVALID_MULTIPART', 'ไม่พบข้อมูลอัปโหลด');
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBodyBytes) throw bookError('UPLOAD_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกินกำหนด', 413);
  const boundary = boundaryFrom(request);
  const delimiter = Buffer.concat([Buffer.from('\r\n'), boundary]);
  // Keep staging beside the private store so promotion is a same-filesystem rename.
  const storageDir = getBookStorageDir();
  await fs.promises.mkdir(storageDir, { recursive: true });
  const tempDir = await fs.promises.mkdtemp(path.join(storageDir, '.upload-'));
  const uploads = {};
  let buffer = Buffer.alloc(0);
  let total = 0;
  let phase = 'first-boundary';
  let current = null;

  async function removeTemps() {
    if (current) {
      // A rejected upload can still have writes or an open in progress.
      current.stream.destroy();
      await current.closed;
    }
    await Promise.all(Object.values(uploads).map((upload) => fs.promises.unlink(upload.tempPath).catch(() => {})));
    if (current?.tempPath) await fs.promises.unlink(current.tempPath).catch(() => {});
    await fs.promises.rmdir(tempDir).catch(() => {});
  }
  async function finishCurrent() {
    if (!current) return;
    current.stream.end();
    await current.closed;
    if (current.stream.errored) throw current.stream.errored;
    uploads[current.name] = { name: current.name, tempPath: current.tempPath, size: current.size, head: Buffer.concat(current.head), filename: current.filename };
    current = null;
  }
  async function append(chunk) {
    if (!current || !chunk.length) return;
    current.size += chunk.length;
    if (current.size > current.maxBytes) throw bookError('UPLOAD_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกินกำหนด', 413);
    let remaining = 64 - current.headLength;
    if (remaining > 0) {
      const head = chunk.subarray(0, remaining);
      current.head.push(head);
      current.headLength += head.length;
    }
    await write(current.stream, chunk);
  }
  async function startPart() {
    const marker = buffer.indexOf(HEADER_END);
    const headerBytes = marker < 0 ? buffer.length - (HEADER_END.length - 1) : marker;
    if (headerBytes > HEADER_LIMIT) throw bookError('INVALID_MULTIPART', 'ส่วนหัวอัปโหลดมีขนาดใหญ่เกินกำหนด');
    if (marker < 0) return false;
    const headers = headersFrom(buffer.subarray(0, marker));
    buffer = buffer.subarray(marker + HEADER_END.length);
    const name = partName(headers);
    const rule = Object.hasOwn(parts, name) ? parts[name] : undefined;
    if (!name || !rule || uploads[name]) throw bookError('INVALID_MULTIPART', 'ฟิลด์อัปโหลดไม่ถูกต้อง');
    const tempPath = path.join(tempDir, crypto.randomUUID());
    const stream = fs.createWriteStream(tempPath, { flags: 'wx' });
    // Errors are handled by write() and finishCurrent(). Keep a listener even between
    // chunks and during destruction so a late error cannot go unhandled.
    stream.on('error', () => {});
    const closed = new Promise((resolve) => stream.once('close', resolve));
    current = { name, filename: partFilename(headers), maxBytes: rule.maxBytes, tempPath, stream, closed, size: 0, head: [], headLength: 0 };
    phase = 'body';
    return true;
  }
  try {
    for await (const raw of Readable.fromWeb(request.body)) {
      const chunk = Buffer.from(raw);
      total += chunk.length;
      if (total > maxBodyBytes) throw bookError('UPLOAD_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกินกำหนด', 413);
      if (phase === 'done') continue;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      let progress = true;
      while (progress) {
        progress = false;
        if (phase === 'first-boundary') {
          if (buffer.length < boundary.length + 2) continue;
          if (!buffer.subarray(0, boundary.length).equals(boundary) || !buffer.subarray(boundary.length, boundary.length + 2).equals(Buffer.from('\r\n'))) throw bookError('INVALID_MULTIPART', 'ขอบเขตอัปโหลดไม่ถูกต้อง');
          buffer = buffer.subarray(boundary.length + 2); phase = 'headers'; progress = true;
        } else if (phase === 'headers') {
          progress = await startPart();
        } else if (phase === 'body') {
          const marker = buffer.indexOf(delimiter);
          if (marker < 0) {
            const keep = Math.min(buffer.length, delimiter.length - 1);
            if (buffer.length > keep) { await append(buffer.subarray(0, buffer.length - keep)); buffer = buffer.subarray(buffer.length - keep); }
            continue;
          }
          await append(buffer.subarray(0, marker));
          buffer = buffer.subarray(marker + delimiter.length);
          phase = 'boundary-tail';
          progress = true;
        } else if (phase === 'boundary-tail') {
          if (buffer.length < 2) continue;
          await finishCurrent();
          if (buffer.subarray(0, 2).equals(Buffer.from('--'))) { buffer = Buffer.alloc(0); phase = 'done'; }
          else if (buffer.subarray(0, 2).equals(Buffer.from('\r\n'))) { buffer = buffer.subarray(2); phase = 'headers'; }
          else throw bookError('INVALID_MULTIPART', 'ขอบเขตอัปโหลดไม่ถูกต้อง');
          progress = true;
        }
      }
    }
    if (phase !== 'done') throw bookError('INVALID_MULTIPART', 'ข้อมูลอัปโหลดไม่สมบูรณ์');
    return { uploads, cleanup: removeTemps };
  } catch (error) {
    await removeTemps().catch(() => {});
    throw error;
  }
}
