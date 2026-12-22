export function parseRangeHeader(header, size) {
  const total = Number(size);
  if (!Number.isInteger(total) || total < 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(String(header || "").trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return null;
  let start;
  let end;
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(startRaw);
    end = endRaw ? Number(endRaw) : total - 1;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start > end ||
      start >= total
    )
      return null;
    end = Math.min(end, total - 1);
  }
  return { start, end, length: end - start + 1 };
}
