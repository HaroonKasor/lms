import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { once } from "node:events";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isMp4MagicBytes, mediaError } from "./validators";
import { appendBoundedPrefix, detectMp4Duration } from './upload-metadata';

export function getMediaStorageDir() {
  return path.resolve(
    process.cwd(),
    String(process.env.MEDIA_STORAGE_DIR || "storage/media"),
  );
}

export function resolveMediaPath(relativePath) {
  const root = getMediaStorageDir();
  const resolved = path.resolve(root, String(relativePath || ""));
  if (!resolved.startsWith(`${root}${path.sep}`))
    throw mediaError("INVALID_FILE_PATH", "Invalid media file path");
  return resolved;
}

/** Best-effort cleanup for a file written before a later database failure. */
export async function removeStoredMediaFile(relativePath) {
  if (!relativePath) return;
  await fs.promises.unlink(resolveMediaPath(relativePath)).catch(() => {});
}

export function maxUploadBytes() {
  const mb = Number(process.env.MEDIA_MAX_UPLOAD_MB || 1024);
  return Math.max(1, Number.isFinite(mb) ? mb : 1024) * 1024 * 1024;
}

const MULTIPART_OVERHEAD = 64 * 1024;
const HEADER_LIMIT = 32 * 1024;
const HEADER_END = Buffer.from("\r\n\r\n");
const CRLF = Buffer.from("\r\n");
const CLOSE_MARKER = Buffer.from("--");

function invalidMultipart() {
  return mediaError("INVALID_UPLOAD", "รูปแบบการอัปโหลดไม่ถูกต้อง");
}

function uploadTooLarge() {
  return mediaError("UPLOAD_TOO_LARGE", "ไฟล์อัปโหลดมีขนาดเกินกำหนด", 413);
}

function multipartBoundary(contentType) {
  const match = /(?:^|;)\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = match?.[1] || match?.[2];
  if (!boundary || boundary.length > 200 || /[\r\n]/.test(boundary)) throw invalidMultipart();
  return boundary;
}

// Retain only an unfinished header or delimiter between request chunks.
async function* multipartFile(source, boundary, maxBodyBytes) {
  const opening = Buffer.from("--" + boundary + "\r\n");
  const delimiter = Buffer.from("\r\n--" + boundary);
  let pending = Buffer.alloc(0);
  let phase = "opening";
  let total = 0;

  for await (const chunk of source) {
    total += chunk.length;
    if (total > maxBodyBytes) throw uploadTooLarge();
    if (phase === "done") continue;
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;

    if (phase === "opening") {
      if (pending.length < opening.length) continue;
      if (!pending.subarray(0, opening.length).equals(opening)) throw invalidMultipart();
      pending = pending.subarray(opening.length);
      phase = "headers";
    }

    if (phase === "headers") {
      const end = pending.indexOf(HEADER_END);
      const headerBytes = end < 0 ? pending.length - (HEADER_END.length - 1) : end;
      if (headerBytes > HEADER_LIMIT) throw invalidMultipart();
      if (end < 0) continue;
      const headers = pending.subarray(0, end).toString("latin1");
      if (!/^content-disposition:[^\r\n]*;\s*filename\s*=/im.test(headers) ||
          !/^content-type:[ \t]*video\/mp4(?:[ \t]*;[^\r\n]*)?[ \t]*$/im.test(headers)) {
        throw mediaError("INVALID_MP4", "ไฟล์วิดีโอ MP4 ไม่ถูกต้อง");
      }
      pending = pending.subarray(end + HEADER_END.length);
      phase = "file";
    }

    if (phase === "file") {
      const marker = pending.indexOf(delimiter);
      if (marker < 0) {
        const emit = pending.length - (delimiter.length - 1);
        if (emit > 0) {
          yield pending.subarray(0, emit);
          pending = Buffer.from(pending.subarray(emit));
        }
        continue;
      }
      if (marker > 0) yield pending.subarray(0, marker);
      pending = pending.subarray(marker + delimiter.length);
      phase = "boundary";
    }

    if (phase === "boundary") {
      if (pending.length < CLOSE_MARKER.length) {
        pending = Buffer.from(pending);
        continue;
      }
      if (!pending.subarray(0, CLOSE_MARKER.length).equals(CLOSE_MARKER)) throw invalidMultipart();
      pending = pending.subarray(CLOSE_MARKER.length);
      phase = "closing-line";
    }

    if (phase === "closing-line") {
      if (pending.length < CRLF.length) {
        pending = Buffer.from(pending);
        continue;
      }
      if (!pending.subarray(0, CRLF.length).equals(CRLF)) throw invalidMultipart();
      pending = Buffer.alloc(0);
      phase = "done";
    }
  }

  // A closing delimiter may be followed immediately by EOF.
  if (phase !== "done" && !(phase === "closing-line" && pending.length === 0)) throw invalidMultipart();
}

async function storeMp4({ body, contentLength, mimeType, boundary = null }) {
  const limit = maxUploadBytes();
  const maxBodyBytes = limit + (boundary ? MULTIPART_OVERHEAD : 0);
  if (Number(contentLength) > maxBodyBytes) throw uploadTooLarge();
  if (!body || typeof body.getReader !== "function") {
    throw mediaError("INVALID_UPLOAD", "ไม่พบข้อมูลอัปโหลด");
  }

  const root = getMediaStorageDir();
  const filename = randomUUID() + ".mp4";
  const destination = path.join(root, filename);
  let opened = false;
  let metadataPrefix = Buffer.alloc(0);
  let sizeBytes = 0;
  try {
    await fs.promises.mkdir(root, { recursive: true });
    const output = fs.createWriteStream(destination, { flags: "wx" });
    const closed = new Promise((resolve) => output.once("close", resolve));
    try {
      // Establish ownership before parsing. A fast parse failure can otherwise
      // destroy the stream while the exclusive open is still in flight.
      await once(output, "open");
      opened = true;
      // The pipeline cancels the input if the destination fails between chunks.
      await pipeline(Readable.fromWeb(body), async function* (input) {
        const file = boundary ? multipartFile(input, boundary, maxBodyBytes) : input;
        for await (const chunk of file) {
          sizeBytes += chunk.length;
          if (sizeBytes > limit) throw uploadTooLarge();
          metadataPrefix = appendBoundedPrefix(metadataPrefix, chunk);
          yield chunk;
        }
        if (!isMp4MagicBytes(metadataPrefix)) throw mediaError("INVALID_MP4", "ไฟล์วิดีโอ MP4 ไม่ถูกต้อง");
      }, output);
    } finally {
      output.destroy();
      await closed;
    }
    return { filePath: filename, mimeType, sizeBytes, durationSec: detectMp4Duration(metadataPrefix) };
  } catch (error) {
    if (opened) await fs.promises.unlink(destination).catch(() => {});
    if (["INVALID_UPLOAD", "INVALID_MP4", "UPLOAD_TOO_LARGE"].includes(error?.code)) throw error;
    throw mediaError("INTERNAL_ERROR", "เกิดข้อผิดพลาดภายในระบบ", 500);
  }
}

export async function writeMp4Upload({ body, contentLength, contentType = "video/mp4" }) {
  const mimeType = String(contentType || "video/mp4").split(";")[0];
  if (mimeType.trim().toLowerCase() === "multipart/form-data") {
    return writeMultipartMp4Upload({ body, contentLength, contentType });
  }
  return storeMp4({ body, contentLength, mimeType: "video/mp4" });
}

export async function writeMultipartMp4Upload({ body, contentLength, contentType }) {
  const boundary = multipartBoundary(String(contentType || ""));
  return storeMp4({ body, contentLength, mimeType: "video/mp4", boundary });
}
