import sanitizeHtml from 'sanitize-html';

// Plain-text storage for package/book Markdown (Phase 6 gap 6). sanitize-html
// escapes text (& < > ") as entities; the stored Markdown keeps the characters
// themselves so clients never decode. HTML is still removed structurally: the
// sanitise + decode pair repeats until the text is stable, so an entity-typed
// tag such as "&lt;script&gt;" is removed as a tag on the next pass and the
// stored text never contains a parseable HTML tag. A lone "<" ("a < b", "<3")
// is not a tag and stays.
const SANITIZER_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
export function decodeSanitizerEntities(text) {
  return String(text ?? '').replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => SANITIZER_ENTITIES[entity]);
}
export function stripHtmlToText(value) {
  let text = String(value ?? '');
  for (let pass = 0; pass < 5; pass += 1) {
    const next = decodeSanitizerEntities(sanitizeHtml(text, { allowedTags: [], allowedAttributes: {}, disallowedTagsMode: 'discard' }));
    if (next === text) return next;
    text = next;
  }
  return text;
}

// Package/book Markdown (QA round 3 N11). HTML is removed by a real parser with
// an empty allowlist (unclosed tags, comments and script/style contents
// included), then Markdown link/image targets with a dangerous scheme are
// neutralised. The result is Markdown text: the renderer must not allow raw HTML.
// Scheme ALLOWLIST (OWASP XSS Prevention Cheat Sheet: allow-list http/https
// URLs): relative paths and #anchors stay; http, https and mailto stay; any
// other scheme (javascript:, data:, vbscript:, file:, ...) becomes "#".
const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto']);
const codePoint = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
function safeTarget(target) {
  // CommonMark decodes character references inside destinations, and allows
  // <...> destinations, so check what the renderer will see (QA round 4 R4-6).
  let decoded = String(target || '').replace(/^\\?(?:<|&lt;)|(?:>|&gt;)$/gi, '')
    .replace(/&#x([0-9a-f]+);?/gi, (all, hex) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (all, dec) => codePoint(Number(dec)))
    .replace(/&(colon|tab|newline);/gi, (all, name) => ({ colon: ':', tab: '\t', newline: '\n' })[name.toLowerCase()]);
  try { decoded = decodeURIComponent(decoded); } catch { /* keep as is */ }
  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, '');
  const scheme = compact.match(/^([a-z][a-z0-9+.-]*):/i);
  return scheme && !ALLOWED_SCHEMES.has(scheme[1].toLowerCase()) ? '#' : target;
}
const CONTAINER_MARKERS = String.raw`(?:[ \t]*(?:>|&gt;|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)))*`;
const REFERENCE_DEFINITION = new RegExp(String.raw`^(${CONTAINER_MARKERS}[ \t]*\[[^\]]+\]:\s*)(\S+)`, 'gim');
export function sanitizeMarkdown(value) {
  let text = stripHtmlToText(value);
  // Inline links and images: [text](target "title") / ![alt](target)
  text = text.replace(/(!?\[[^\]]*\]\()\s*(<[^>]*>|[^)\s]*)([^)]*\))/g, (all, open, target, rest) => `${open}${safeTarget(target.replace(/^<|>$/g, ''))}${rest}`);
  // Reference definitions: [id]: target. CommonMark allows them inside any block
  // container (spec 0.31.2 section 4.7), so a chain of block-quote (">", escaped
  // to "&gt;" above) and list markers ("-", "*", "+", "1.", "1)") may precede
  // the label, and the destination may sit on the next line (QA round 4 R4-6).
  text = text.replace(REFERENCE_DEFINITION, (all, head, target) => `${head}${safeTarget(target)}`);
  // Dangerous-scheme autolinks, raw or entity-written: <javascript:...>
  text = text.replace(/(?:<|&lt;)\s*(?:javascript|vbscript|data)\s*:[^>&]*(?:>|&gt;)/gi, '');
  return text.trim().slice(0, 100000);
}
