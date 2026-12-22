import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { bookError } from './errors';

const MB = 1024 * 1024;
const limit = (key, fallback) => Math.max(1, Number(process.env[key] || fallback) || fallback) * MB;
export const bookPdfLimit = () => limit('BOOK_MAX_PDF_MB', 100);
export const bookCoverLimit = () => limit('BOOK_MAX_COVER_MB', 5);
export const bookPageLimit = () => Math.max(1, Number(process.env.BOOK_MAX_PAGES || 2000) || 2000);
export function getBookStorageDir() { return path.resolve(process.cwd(), String(process.env.BOOK_STORAGE_DIR || process.env.MEDIA_STORAGE_DIR || 'storage/books')); }
export function resolveBookPath(relative) {
  const root = getBookStorageDir(); const value = path.resolve(root, String(relative || ''));
  if (!value.startsWith(`${root}${path.sep}`)) throw bookError('INVALID_FILE_PATH', 'พาธไฟล์ไม่ถูกต้อง', 400);
  return value;
}
export function isPdfMagic(bytes) { return Buffer.from(bytes).subarray(0, 5).toString('ascii') === '%PDF-'; }
export function imageExtension(bytes) {
  const b = Buffer.from(bytes);
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 12 && b.subarray(0,4).toString('ascii') === 'RIFF' && b.subarray(8,12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}
export function imageContentType(bytes) {
  const ext = imageExtension(bytes);
  return ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : null;
}
// This is deliberately a bounded lexical parser, not a PDF interpreter. It never
// executes embedded actions/JavaScript, only counts page dictionaries in bytes.
// /Encrypt anywhere in the file (trailer, xref-stream dictionary, any revision),
// including names written with #xx escapes such as /Encr#79pt (QA round 3 N12).
function hasEncryptName(text) {
  return /\/Encrypt\b/.test(text.replace(/#([0-9a-fA-F]{2})/g, (m, hex) => String.fromCharCode(parseInt(hex, 16))));
}
export function inspectPdf(bytes) {
  const value = Buffer.from(bytes);
  if (!isPdfMagic(value)) throw bookError('INVALID_PDF', 'ไฟล์ต้องเป็น PDF ที่ถูกต้อง');
  if (hasEncryptName(value.toString('latin1'))) throw bookError('ENCRYPTED_PDF', 'ไม่รองรับ PDF ที่เข้ารหัสหรือมีรหัสผ่าน');
  const matches = value.toString('latin1').match(/\/Type\s*\/Page(?!s)\b/g) || [];
  if (!matches.length) throw bookError('PDF_PAGE_COUNT_FAILED', 'ไม่สามารถนับจำนวนหน้า PDF ได้');
  if (matches.length > bookPageLimit()) throw bookError('PDF_TOO_MANY_PAGES', 'PDF มีจำนวนหน้ามากเกินกำหนด');
  return { pageCount: matches.length, encrypted: false };
}
export async function inspectPdfFile(filePath, size) {
  const head = Buffer.alloc(5); const handle = await fs.promises.open(filePath, 'r');
  try { await handle.read(head, 0, 5, 0); } finally { await handle.close(); }
  if (!isPdfMagic(head)) throw bookError('INVALID_PDF', 'ไฟล์ต้องเป็น PDF ที่ถูกต้อง');
  let pages = 0; let tail = Buffer.alloc(0); let encrypted = false;
  for await (const chunk of fs.createReadStream(filePath)) {
    const value = Buffer.concat([tail, chunk]); const text = value.toString('latin1');
    const matcher = /\/Type\s*\/Page(?!s)\b/g; let match;
    while ((match = matcher.exec(text))) if (match.index + match[0].length > tail.length) pages += 1;
    if (pages > bookPageLimit()) throw bookError('PDF_TOO_MANY_PAGES', 'PDF มีจำนวนหน้ามากเกินกำหนด');
    // Every byte is scanned (bounded by the upload size limit), with a 64-byte overlap.
    if (!encrypted && hasEncryptName(text)) encrypted = true;
    tail = value.subarray(Math.max(0, value.length - 64));
  }
  if (encrypted) throw bookError('ENCRYPTED_PDF', 'ไม่รองรับ PDF ที่เข้ารหัสหรือมีรหัสผ่าน');
  if (!pages) throw bookError('PDF_PAGE_COUNT_FAILED', 'ไม่สามารถนับจำนวนหน้า PDF ได้');
  return { pageCount: pages, encrypted: false, sizeBytes: size };
}
export async function promoteParsedUpload(upload, kind) {
  const max = kind === 'pdf' ? bookPdfLimit() : bookCoverLimit();
  if (!upload || upload.size > max) throw bookError('UPLOAD_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกินกำหนด', 413);
  let ext; let metadata = {};
  if (kind === 'pdf') { metadata = await inspectPdfFile(upload.tempPath, upload.size); ext = 'pdf'; }
  else { ext = imageExtension(upload.head); if (!ext) throw bookError('INVALID_COVER', 'รูปปกต้องเป็น PNG, JPEG หรือ WebP'); }
  const root = getBookStorageDir(); await fs.promises.mkdir(root, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`; await fs.promises.rename(upload.tempPath, path.join(root, name));
  return { path: name, sizeBytes: upload.size, ...metadata };
}
export async function imageContentTypeFromFile(filePath) {
  const handle = await fs.promises.open(filePath, 'r'); const bytes = Buffer.alloc(64);
  try { const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0); return imageContentType(bytes.subarray(0, bytesRead)); } finally { await handle.close(); }
}
export async function saveUpload(file, kind) {
  if (!file || typeof file.arrayBuffer !== 'function') throw bookError('FILE_REQUIRED', 'ต้องเลือกไฟล์');
  const bytes = Buffer.from(await file.arrayBuffer());
  const max = kind === 'pdf' ? bookPdfLimit() : bookCoverLimit();
  if (bytes.length > max) throw bookError('UPLOAD_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกินกำหนด', 413);
  let ext; let metadata = {};
  if (kind === 'pdf') { metadata = inspectPdf(bytes); ext = 'pdf'; }
  else { ext = imageExtension(bytes); if (!ext) throw bookError('INVALID_COVER', 'รูปปกต้องเป็น PNG, JPEG หรือ WebP'); }
  const root = getBookStorageDir(); await fs.promises.mkdir(root, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`; await fs.promises.writeFile(path.join(root, name), bytes, { flag: 'wx' });
  return { path: name, sizeBytes: bytes.length, ...metadata };
}

/**
 * The uploader's file name, made safe to show (Phase 6 gap 2): no path, no
 * control, bidi-override or invisible format characters (they can spoof the
 * extension, e.g. "cv\u202Efdp.exe"), whitespace collapsed, at most 200
 * characters with the extension kept. Display only; storage names are UUIDs.
 * Returns null when nothing printable is left.
 */
export function sanitizeUploadName(value) {
  if (typeof value !== 'string') return null;
  const base = value.split(/[\\/]/).pop() || '';
  const clean = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (!clean) return null;
  if (clean.length <= 200) return clean;
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : '';
  return `${clean.slice(0, 200 - ext.length)}${ext}`;
}
