// Validates the "come back here after login" path (`next`). Only same-site,
// absolute paths survive: no scheme, no protocol-relative "//host", no
// backslash tricks ("/\host" is "//host" to browsers), no control characters.
// Anything else falls back to `fallback` (default: no next at all).

const MAX_LENGTH = 512;

export function safeNextPath(raw, fallback = null) {
    if (typeof raw !== 'string') return fallback;
    const value = raw.trim();
    if (!value || value.length > MAX_LENGTH) return fallback;
    if (!value.startsWith('/')) return fallback;
    if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
    if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        return fallback;
    }
    // Encoded variants of the same tricks ("/%2F%2Fevil.com", "/%5Cevil").
    if (decoded.startsWith('//') || decoded.startsWith('/\\') || /[\u0000-\u001f\u007f\\]/.test(decoded)) return fallback;
    try {
        const base = 'https://same-site.invalid';
        const url = new URL(value, base);
        if (url.origin !== base) return fallback;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return fallback;
    }
}

/** The page a learner returns to after the login modal, with the enrol flag. */
export function courseReturnPath(courseId) {
    const id = Number(courseId);
    if (!Number.isInteger(id) || id <= 0) return '/courses';
    return `/courses/${id}?enroll=1`;
}

/** "/login?next=…" style link with a validated next. */
export function withNext(path, next) {
    const safe = safeNextPath(next);
    return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
}
