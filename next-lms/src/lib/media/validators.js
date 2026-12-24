const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const UPLOADED_IMAGE_URL = /^\/api\/uploads\/image\?file=[A-Za-z0-9._-]+\.(?:png|jpe?g|webp)$/;

// Match the URL produced by POST /api/uploads/image, with exactly one file parameter.
export function isUploadedImageUrl(value) {
  return typeof value === "string" &&
    value.length <= 500 &&
    UPLOADED_IMAGE_URL.test(value) &&
    !value.includes("..");
}

export function mediaError(code, message, status = 400, details = null) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

export function parseYouTubeId(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (YOUTUBE_ID.test(raw)) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  let id = "";
  if (host === "youtu.be")
    id = url.pathname.split("/").filter(Boolean)[0] || "";
  if (host.endsWith("youtube.com")) {
    id =
      url.searchParams.get("v") ||
      url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)?.[1] ||
      "";
  }
  return YOUTUBE_ID.test(id) ? id : null;
}

export function isMp4MagicBytes(bytes) {
  const data =
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (data.length < 12 || String.fromCharCode(...data.slice(4, 8)) !== "ftyp")
    return false;
  const brand = String.fromCharCode(...data.slice(8, 12)).toLowerCase();
  return /^(mp4|iso|avc|m4v|3gp|qt)/.test(brand);
}

export function validateSegments(value) {
  if (!Array.isArray(value))
    throw mediaError("INVALID_SEGMENTS", "Segments must be an array");
  let previousEnd = -1;
  const segments = value.map((row) => {
    const start = Number(row?.start);
    const end = Number(row?.end);
    const text = String(row?.text || "").trim();
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= end ||
      !text ||
      text.length > 500
    ) {
      throw mediaError(
        "INVALID_SEGMENTS",
        "Each segment needs valid start, end, and text",
      );
    }
    if (start < previousEnd)
      throw mediaError(
        "INVALID_SEGMENTS",
        "Segments must be sorted and non-overlapping",
      );
    previousEnd = end;
    return { start, end, text };
  });
  return segments;
}

export function parseCategoryInput(input = {}) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 60)
    throw mediaError("INVALID_NAME", "Name must be 1–60 characters");
  const sortOrder = input.sortOrder ?? 0;
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 2147483647)
    throw mediaError("INVALID_ORDER", "Sort order must be a non-negative integer");
  return { name, sortOrder };
}

export function parseMediaInput(input = {}) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 120)
    throw mediaError("INVALID_TITLE", "Title must be 1–120 characters");
  if (input.description != null && typeof input.description !== "string")
    throw mediaError("INVALID_DESCRIPTION", "Description must be a string");
  if (input.active != null && typeof input.active !== "boolean")
    throw mediaError("INVALID_STATUS", "Active must be a boolean");
  if (input.durationSec != null && (!Number.isInteger(input.durationSec) || input.durationSec < 0 || input.durationSec > 2147483647))
    throw mediaError("INVALID_DURATION", "Duration must be a non-negative integer");
  const description = input.description == null ? null : input.description.trim();
  const tags = input.tags == null ? [] : input.tags;
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string"))
    throw mediaError("INVALID_TAGS", "Tags must be a string array");
  return {
    title,
    description,
    tags: tags.map((tag) => tag.trim()).filter(Boolean),
  };
}

export function parseCourseInput(input = {}) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 120)
    throw mediaError("INVALID_TITLE", "Title must be 1–120 characters");
  if (input.description != null && typeof input.description !== "string")
    throw mediaError("INVALID_DESCRIPTION", "Description must be a string");
  if (input.isPublic != null && typeof input.isPublic !== "boolean")
    throw mediaError("INVALID_STATUS", "Public visibility must be a boolean");
  const coverPath = input.coverPath;
  if (coverPath != null && coverPath !== "" && !isUploadedImageUrl(coverPath))
    throw mediaError("INVALID_COVER_IMAGE", "รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น");
  const { completionMode: mode, completionPercent: percent, seekPolicy: policy } = input;
  const completionMode = typeof mode === "string" ? (mode || "ALL_ITEMS").toUpperCase() : mode ?? "ALL_ITEMS";
  const validPercentType = percent == null || typeof percent === "number" || typeof percent === "string";
  const completionPercent = typeof percent === "string" ? Number(percent) : percent ?? null;
  if (
    !["ALL_ITEMS", "PERCENT"].includes(completionMode) ||
    !validPercentType ||
    (completionMode === "PERCENT" &&
      (!Number.isInteger(completionPercent) || completionPercent < 1 || completionPercent > 100))
  ) {
    throw mediaError("INVALID_COMPLETION", "เงื่อนไขการเรียนจบไม่ถูกต้อง");
  }
  const seekPolicy = typeof policy === "string" ? (policy || "FREE").toUpperCase() : policy ?? "FREE";
  if (!["FREE", "NO_SKIP_UNWATCHED"].includes(seekPolicy))
    throw mediaError("INVALID_SEEK_POLICY", "นโยบายการเลื่อนวิดีโอไม่ถูกต้อง");
  return {
    title,
    ...(coverPath === undefined ? {} : { coverPath: coverPath === "" ? null : coverPath }),
    completionMode,
    completionPercent: completionMode === "PERCENT" ? completionPercent : null,
    seekPolicy,
  };
}
