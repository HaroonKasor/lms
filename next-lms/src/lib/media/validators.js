const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function mediaError(code, message, status = 400, details = null) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

export function parseYouTubeId(value) {
  const raw = String(value || "").trim();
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

export function parseMediaInput(input = {}) {
  const title = String(input.title || "").trim();
  if (!title || title.length > 120)
    throw mediaError("INVALID_TITLE", "Title must be 1–120 characters");
  const description =
    input.description == null ? null : String(input.description).trim();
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
  const title = String(input.title || "").trim();
  if (!title || title.length > 120)
    throw mediaError("INVALID_TITLE", "Title must be 1–120 characters");
  const completionMode = String(
    input.completionMode || "ALL_ITEMS",
  ).toUpperCase();
  const completionPercent =
    input.completionPercent == null ? null : Number(input.completionPercent);
  if (
    !["ALL_ITEMS", "PERCENT"].includes(completionMode) ||
    (completionMode === "PERCENT" &&
      (!Number.isInteger(completionPercent) ||
        completionPercent < 1 ||
        completionPercent > 100))
  ) {
    throw mediaError(
      "INVALID_COMPLETION",
      "PERCENT completion requires a percentage from 1 to 100",
    );
  }
  const seekPolicy = String(input.seekPolicy || "FREE").toUpperCase();
  if (!["FREE", "NO_SKIP_UNWATCHED"].includes(seekPolicy))
    throw mediaError("INVALID_SEEK_POLICY", "Invalid seek policy");
  return {
    title,
    completionMode,
    completionPercent: completionMode === "PERCENT" ? completionPercent : null,
    seekPolicy,
  };
}
