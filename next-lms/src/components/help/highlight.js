// Search-term highlighting as data, never as HTML: text is split into
// { text, match } parts and rendered as React text nodes (no
// dangerouslySetInnerHTML), so a snippet containing "<script>" stays text.

const MAX_PARTS = 200;

/** Case-insensitive split of `text` around every occurrence of `query`. */
export function splitMatches(text, query) {
    const source = String(text ?? '');
    const needle = String(query ?? '').trim().toLocaleLowerCase();
    if (!needle || !source) return [{ text: source, match: false }];
    const lower = source.toLocaleLowerCase();
    // toLocaleLowerCase can change length for a few scripts; then fall back to no highlight.
    if (lower.length !== source.length) return [{ text: source, match: false }];
    const parts = [];
    let from = 0;
    while (from <= source.length && parts.length < MAX_PARTS) {
        const at = lower.indexOf(needle, from);
        if (at < 0) break;
        if (at > from) parts.push({ text: source.slice(from, at), match: false });
        parts.push({ text: source.slice(at, at + needle.length), match: true });
        from = at + needle.length;
    }
    if (from < source.length) parts.push({ text: source.slice(from), match: false });
    return parts.length ? parts : [{ text: source, match: false }];
}
