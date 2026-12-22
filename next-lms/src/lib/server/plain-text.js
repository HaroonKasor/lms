// Plain-text reasons shown to learners (QA round 3 N14): stored as text, never
// HTML (the UI escapes it). Control characters other than newline are removed,
// whitespace is trimmed, and the length is capped.

/** Returns { value } (string or null when empty) or { error } for a non-string / too long. */
export function plainReason(input, { max = 500 } = {}) {
    if (input === undefined || input === null) return { value: null };
    if (typeof input !== 'string') return { error: 'type' };
    const value = input
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .trim();
    if (value.length > max) return { error: 'length' };
    return { value: value || null };
}
