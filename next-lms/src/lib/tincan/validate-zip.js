import AdmZip from "adm-zip";
import {
  getZipEntryDetails,
  inflateZipEntry,
  isUnsafeZipPath,
} from "./extract";

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 20000;
export const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 10 * 1024 * 1024;

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

function isSymlink(entry) {
  const attributes = Number(entry?.header?.attr || 0) >>> 0;
  return ((attributes >>> 16) & 0o170000) === 0o120000;
}

function hasActivity(manifest) {
  return /<activity(?:\s|>)/i.test(manifest);
}

export function validateTinCanZip(buffer, options = {}) {
  const maxUploadBytes = options.maxUploadBytes || MAX_UPLOAD_BYTES;
  const maxZipEntries = options.maxZipEntries || MAX_ZIP_ENTRIES;
  const maxUncompressedBytes =
    options.maxUncompressedBytes || MAX_UNCOMPRESSED_BYTES;
  const maxManifestBytes = options.maxManifestBytes || MAX_MANIFEST_BYTES;

  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 4 ||
    !buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  ) {
    return fail("NOT_ZIP", "The upload must be a ZIP archive.");
  }
  if (buffer.length > maxUploadBytes) {
    return fail("TOO_LARGE", "The ZIP archive must not exceed 200 MB.");
  }

  let zip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    return fail("NOT_ZIP", "The upload must be a valid ZIP archive.");
  }

  const entries = zip.getEntries();
  if (entries.length > maxZipEntries) {
    return fail("TOO_MANY_FILES", "The ZIP archive contains too many files.");
  }

  let uncompressedBytes = 0;
  let manifestEntry = null;
  for (const entry of entries) {
    if (isUnsafeZipPath(entry.entryName) || isSymlink(entry)) {
      return fail("UNSAFE_PATH", "The ZIP archive contains an unsafe path.");
    }

    let details;
    try {
      details = getZipEntryDetails(entry);
    } catch {
      return fail(
        "UNSAFE_ENTRY",
        "The ZIP archive contains an unsupported or unsafe entry.",
      );
    }
    uncompressedBytes += details.declaredSize;
    if (uncompressedBytes > maxUncompressedBytes) {
      return fail(
        "UNCOMPRESSED_TOO_LARGE",
        "The ZIP archive expands beyond 1 GB.",
      );
    }

    if (
      !entry.isDirectory &&
      String(entry.entryName)
        .replace(/\\/g, "/")
        .split("/")
        .pop()
        .toLowerCase() === "tincan.xml"
    ) {
      manifestEntry = entry;
    }
  }

  if (!manifestEntry) {
    return fail("NO_MANIFEST", "The ZIP archive does not contain tincan.xml.");
  }

  if (Number(manifestEntry.header?.size || 0) > maxManifestBytes) {
    return fail("MANIFEST_TOO_LARGE", "tincan.xml must not exceed 10 MB.");
  }

  let manifest;
  try {
    manifest = inflateZipEntry(manifestEntry, maxManifestBytes + 1).toString(
      "utf8",
    );
  } catch {
    return fail("NOT_ZIP", "The ZIP archive could not be read.");
  }

  if (!hasActivity(manifest)) {
    return fail("NO_ACTIVITY", "tincan.xml does not contain an activity.");
  }

  return { ok: true, zip };
}
