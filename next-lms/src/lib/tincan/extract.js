import fs from "fs";
import path from "path";
import zlib from "zlib";

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;

const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

export function isUnsafeZipPath(entryName) {
  const raw = String(entryName || "");
  if (!raw || /[\x00-\x1f<>:"|?*]/.test(raw)) return true;
  if (raw.startsWith("/") || raw.startsWith("\\") || /^[a-z]:/i.test(raw))
    return true;

  const normalized = raw.replace(/\\/g, "/");
  return normalized
    .split("/")
    .filter(Boolean)
    .some(
      (segment) =>
        segment === "." ||
        segment === ".." ||
        /^[a-z]:/i.test(segment) ||
        /[. ]$/.test(segment) ||
        WINDOWS_DEVICE_NAME.test(segment),
    );
}

export function getZipEntryDetails(entry) {
  const header = entry?.header || {};
  const declaredSize = Number(header.size);
  const compressedSize = Number(header.compressedSize);
  const method = Number(header.method);
  if (
    !Number.isSafeInteger(declaredSize) ||
    declaredSize < 0 ||
    !Number.isSafeInteger(compressedSize) ||
    compressedSize < 0
  ) {
    throw new Error("ZIP entry has an invalid size");
  }
  if (compressedSize > 0 && declaredSize === 0) {
    throw new Error("ZIP entry declares zero bytes with compressed data");
  }
  if (method !== 0 && method !== 8)
    throw new Error("ZIP entry uses an unsupported compression method");
  if (header.encrypted)
    throw new Error("Encrypted ZIP entries are not supported");
  return { declaredSize, compressedSize, method };
}

/** Inflate an entry without letting its declared size allocate an unbounded buffer. */
export function inflateZipEntry(entry, maxOutputLength) {
  const { declaredSize, method } = getZipEntryDetails(entry);
  const limit = Number(maxOutputLength);
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new Error("Invalid ZIP output limit");
  const compressed = Buffer.from(entry.getCompressedData());
  let data;
  if (method === 0) {
    data = compressed;
  } else {
    data = zlib.inflateRawSync(compressed, { maxOutputLength: limit });
  }
  if (data.length > limit || data.length !== declaredSize) {
    throw new Error("ZIP entry size does not match its declared size");
  }
  return data;
}

export function extractZipSafely(zip, destinationDir, options = {}) {
  const maxUncompressedBytes =
    options.maxUncompressedBytes || DEFAULT_MAX_UNCOMPRESSED_BYTES;
  const destinationRoot = path.resolve(destinationDir);
  let totalExtractedBytes = 0;

  for (const entry of zip.getEntries()) {
    if (isUnsafeZipPath(entry?.entryName))
      throw new Error("Invalid ZIP entry path");
    const rawName = String(entry.entryName).replace(/\\/g, "/");
    const targetPath = path.resolve(destinationRoot, ...rawName.split("/"));
    if (!targetPath.startsWith(`${destinationRoot}${path.sep}`)) {
      throw new Error("ZIP entry escapes destination directory");
    }

    if (entry.isDirectory) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    const { declaredSize } = getZipEntryDetails(entry);
    const remaining = maxUncompressedBytes - totalExtractedBytes;
    if (declaredSize > remaining)
      throw new Error("ZIP package is too large after extraction");
    const data = inflateZipEntry(entry, Math.min(declaredSize, remaining) + 1);
    totalExtractedBytes += data.length;
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, data, { mode: 0o600 });
  }
}
