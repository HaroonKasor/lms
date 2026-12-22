import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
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

export async function writeMp4Upload({
  body,
  contentLength,
  contentType = "video/mp4",
}) {
  if (String(contentType).toLowerCase().startsWith("multipart/form-data")) {
    return writeMultipartMp4Upload({ body, contentLength, contentType });
  }
  const limit = maxUploadBytes();
  if (Number.isFinite(Number(contentLength)) && Number(contentLength) > limit)
    throw mediaError("UPLOAD_TOO_LARGE", "Upload exceeds media size limit");
  if (!body || typeof body.getReader !== "function")
    throw mediaError("INVALID_UPLOAD", "Upload body is required");
  const root = getMediaStorageDir();
  await fs.promises.mkdir(root, { recursive: true });
  const filename = `${randomUUID()}.mp4`;
  const destination = path.join(root, filename);
  const stream = fs.createWriteStream(destination, { flags: "wx" });
  const reader = body.getReader();
  const first = [];
  let metadataPrefix = Buffer.alloc(0);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      size += chunk.byteLength;
      if (size > limit)
        throw mediaError("UPLOAD_TOO_LARGE", "Upload exceeds media size limit");
      if (first.length < 16) first.push(...chunk.slice(0, 16 - first.length));
      metadataPrefix = appendBoundedPrefix(metadataPrefix, chunk);
      if (!stream.write(Buffer.from(chunk)))
        await new Promise((resolve) => stream.once("drain", resolve));
    }
    await new Promise((resolve, reject) => {
      stream.end(resolve);
      stream.once("error", reject);
    });
    if (!isMp4MagicBytes(new Uint8Array(first)))
      throw mediaError("INVALID_MP4", "Upload is not an MP4 file");
    return {
      filePath: filename,
      mimeType: String(contentType).split(";")[0] || "video/mp4",
      sizeBytes: size,
      durationSec: detectMp4Duration(metadataPrefix),
    };
  } catch (error) {
    stream.destroy();
    await fs.promises.unlink(destination).catch(() => {});
    throw error;
  }
}

// A deliberately small streaming multipart reader: it retains only multipart headers
// and a boundary-sized tail, so MP4 payload bytes are never buffered in memory.
export async function writeMultipartMp4Upload({
  body,
  contentLength,
  contentType,
}) {
  const boundary =
    /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(String(contentType || ""))?.[1] ||
    /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(String(contentType || ""))?.[2];
  if (!boundary)
    throw mediaError("INVALID_UPLOAD", "Multipart boundary is missing");
  const limit = maxUploadBytes();
  if (
    Number.isFinite(Number(contentLength)) &&
    Number(contentLength) > limit + 65536
  )
    throw mediaError("UPLOAD_TOO_LARGE", "Upload exceeds media size limit");
  const root = getMediaStorageDir();
  await fs.promises.mkdir(root, { recursive: true });
  const filename = `${randomUUID()}.mp4`;
  const destination = path.join(root, filename);
  const output = fs.createWriteStream(destination, { flags: "wx" });
  const reader = body?.getReader?.();
  if (!reader) throw mediaError("INVALID_UPLOAD", "Upload body is required");
  const headerEnd = Buffer.from("\r\n\r\n");
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  let pending = Buffer.alloc(0);
  let inFile = false;
  let size = 0;
  const first = [];
  let metadataPrefix = Buffer.alloc(0);
  const write = async (chunk) => {
    if (!chunk.length) return;
    size += chunk.length;
    if (size > limit)
      throw mediaError("UPLOAD_TOO_LARGE", "Upload exceeds media size limit");
    if (first.length < 16) first.push(...chunk.subarray(0, 16 - first.length));
    metadataPrefix = appendBoundedPrefix(metadataPrefix, chunk);
    if (!output.write(chunk))
      await new Promise((resolve) => output.once("drain", resolve));
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending = Buffer.concat([pending, Buffer.from(value)]);
      if (!inFile) {
        const end = pending.indexOf(headerEnd);
        if (end < 0) {
          if (pending.length > 32768)
            throw mediaError(
              "INVALID_UPLOAD",
              "Multipart headers are too large",
            );
          continue;
        }
        const headers = pending
          .subarray(0, end)
          .toString("latin1")
          .toLowerCase();
        if (
          !headers.includes("filename=") ||
          !headers.includes("content-type: video/mp4")
        )
          throw mediaError("INVALID_MP4", "A video/mp4 file is required");
        pending = pending.subarray(end + headerEnd.length);
        inFile = true;
      }
      const boundaryAt = pending.indexOf(delimiter);
      if (boundaryAt >= 0) {
        await write(pending.subarray(0, boundaryAt));
        pending = Buffer.alloc(0);
        break;
      }
      if (pending.length > delimiter.length) {
        await write(pending.subarray(0, pending.length - delimiter.length));
        pending = pending.subarray(pending.length - delimiter.length);
      }
    }
    if (!inFile || !isMp4MagicBytes(new Uint8Array(first)))
      throw mediaError("INVALID_MP4", "Upload is not an MP4 file");
    await new Promise((resolve, reject) => {
      output.end(resolve);
      output.once("error", reject);
    });
    return { filePath: filename, mimeType: "video/mp4", sizeBytes: size, durationSec: detectMp4Duration(metadataPrefix) };
  } catch (error) {
    output.destroy();
    await fs.promises.unlink(destination).catch(() => {});
    throw error;
  }
}
