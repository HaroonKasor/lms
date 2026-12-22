// Lesson-package Markdown helpers, shared by the learner player and the admin
// editor (pure, unit-tested).
//
// The server now stores page Markdown as plain characters ("a & b < c" as
// typed; Phase 6 gap 6). Rows saved before that may still hold "&amp;" and
// friends, so decodeEntities stays for them. It makes ONE pass over the text:
// "&amp;lt;" becomes "&lt;", never "<" (no double decoding), so text a
// learner sees is exactly one step from what is stored. Everything renders
// as React text nodes through ui/RichText's Markdown, never as HTML.
//
// Images: the only image a page may show is its own package image,
//   ![caption](/api/lesson-packages/<packageId>/images/<uuid>.<png|jpg|webp>)
// Any other image line stays plain text (no remote URLs, no data: URIs).

export const IMAGE_REF = /^[0-9a-f-]{36}\.(png|jpg|webp)$/;
const IMAGE_LINE = /^!\[([^\]]{0,300})\]\(\s*\/api\/lesson-packages\/(\d{1,12})\/images\/([0-9a-f-]{36}\.(?:png|jpg|webp))\s*\)$/;

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
/** One pass, known entities only (String.replace never re-scans its own output). */
export function decodeEntities(text) {
    return String(text ?? '').replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITIES[m] ?? m);
}

export const packageImageUrl = (packageId, ref) => `/api/lesson-packages/${encodeURIComponent(String(packageId))}/images/${encodeURIComponent(ref)}`;

export function imageLine(packageId, ref, caption = '') {
    const alt = String(caption || '').replace(/[[\]\r\n]/g, ' ').trim().slice(0, 300);
    return `![${alt}](${packageImageUrl(packageId, ref)})`;
}

/** Parse one image line; only this package's own images count. */
export function parseImageLine(line, packageId) {
    const match = IMAGE_LINE.exec(String(line || '').trim());
    if (!match || (packageId != null && Number(match[2]) !== Number(packageId))) return null;
    // No decoding here: callers pass text splitTitle() already decoded once.
    return { caption: match[1], ref: match[3] };
}

/** "# ชื่อหน้า" on the first line is the page title; the rest is the body. */
export function splitTitle(markdown) {
    const text = decodeEntities(String(markdown || '').replace(/\r\n?/g, '\n')).trim();
    const match = /^#\s+(.+)(\n|$)/.exec(text);
    if (!match) return { title: '', body: text };
    return { title: match[1].trim(), body: text.slice(match[0].length).trim() };
}

/** Body → ordered segments: Markdown runs and package images. */
export function segments(body, packageId) {
    const out = [];
    let run = [];
    const flush = () => {
        const text = run.join('\n').trim();
        if (text) out.push({ type: 'md', text });
        run = [];
    };
    for (const line of String(body || '').split('\n')) {
        const image = parseImageLine(line, packageId);
        if (image) {
            flush();
            out.push({ type: 'image', ...image });
        } else run.push(line);
    }
    flush();
    return out;
}
