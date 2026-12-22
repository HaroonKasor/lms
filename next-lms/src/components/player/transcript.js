// Transcript helpers (B3.2 active line, B4.3 search).
// Everything here returns plain data; the components render it as React text,
// never as HTML, so transcript content can never inject markup.

export const MAX_SEGMENTS = 5000;
export const MAX_SEGMENT_TEXT = 500;
export const MAX_QUERY = 100;

/** API segments → sorted [{ start, end, text }] with finite numbers and capped text. */
export function normalizeSegments(raw) {
    if (!Array.isArray(raw)) return [];
    const rows = [];
    for (const item of raw.slice(0, MAX_SEGMENTS)) {
        if (!item || typeof item !== 'object') continue;
        const start = Number(item.start);
        const end = Number(item.end);
        const text = typeof item.text === 'string' ? item.text.trim().slice(0, MAX_SEGMENT_TEXT) : '';
        if (!Number.isFinite(start) || start < 0 || !text) continue;
        rows.push({ start, end: Number.isFinite(end) && end > start ? end : null, text });
    }
    rows.sort((a, b) => a.start - b.start);
    // A missing end runs to the next line (or 5 s for the last one).
    return rows.map((row, index) => ({
        ...row,
        end: row.end ?? (rows[index + 1] ? rows[index + 1].start : row.start + 5),
    }));
}

/**
 * Index of the line at `time`: the last line that has started.
 * `strict` (captions) also requires time < end, else -1.
 */
export function findActiveIndex(segments, time, { strict = false } = {}) {
    const t = Number(time);
    if (!Array.isArray(segments) || segments.length === 0 || !Number.isFinite(t)) return -1;
    let lo = 0;
    let hi = segments.length - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (segments[mid].start <= t) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    if (found >= 0 && strict && t >= segments[found].end) return -1;
    return found;
}

/** Trimmed, single-spaced, capped search text. */
export function normalizeQuery(query) {
    if (typeof query !== 'string') return '';
    return query.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
}

// Case-insensitive only when lower-casing keeps the length, so offsets into
// the original text stay exact (some characters change length when folded).
function folded(text, query) {
    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();
    if (lowerText.length === text.length && lowerQuery.length === query.length) return [lowerText, lowerQuery];
    return [text, query];
}

function offsetsOf(text, query) {
    const [hay, needle] = folded(text, query);
    const offsets = [];
    if (!needle) return offsets;
    let from = 0;
    while (from <= hay.length - needle.length) {
        const at = hay.indexOf(needle, from);
        if (at < 0) break;
        offsets.push(at);
        from = at + needle.length;
    }
    return offsets;
}

/** Every occurrence, in reading order: [{ index: segmentIndex, offset }]. */
export function findMatches(segments, query) {
    const q = normalizeQuery(query);
    if (!q || !Array.isArray(segments)) return [];
    const matches = [];
    segments.forEach((segment, index) => {
        for (const offset of offsetsOf(segment.text, q)) matches.push({ index, offset });
    });
    return matches;
}

/**
 * Split `text` into parts for highlighting: [{ text, match, offset }].
 * Plain strings only — the caller renders `match` parts inside <mark>.
 */
export function splitHighlight(text, query) {
    const source = typeof text === 'string' ? text : '';
    const q = normalizeQuery(query);
    if (!q) return [{ text: source, match: false, offset: 0 }];
    const parts = [];
    let cursor = 0;
    for (const at of offsetsOf(source, q)) {
        if (at > cursor) parts.push({ text: source.slice(cursor, at), match: false, offset: cursor });
        parts.push({ text: source.slice(at, at + q.length), match: true, offset: at });
        cursor = at + q.length;
    }
    if (cursor < source.length) parts.push({ text: source.slice(cursor), match: false, offset: cursor });
    return parts.length ? parts : [{ text: source, match: false, offset: 0 }];
}
