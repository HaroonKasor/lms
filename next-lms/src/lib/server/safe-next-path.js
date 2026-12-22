// Server counterpart of the client login `next` validator. Keep this strict:
// browsers treat backslashes as path separators in enough contexts to turn an
// apparently local path into a protocol-relative URL.
const MAX_LENGTH = 512;

export function safeNextPath(raw, fallback = null) {
    if (typeof raw !== 'string') return fallback;
    const value = raw.trim();
    if (!value || value.length > MAX_LENGTH || !value.startsWith('/')) return fallback;
    if (value.startsWith('//') || value.startsWith('/\\') || /[\u0000-\u001f\u007f\\]/.test(value)) return fallback;

    let decoded;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        return fallback;
    }
    if (decoded.startsWith('//') || decoded.startsWith('/\\') || /[\u0000-\u001f\u007f\\]/.test(decoded)) return fallback;

    try {
        const base = 'https://same-site.invalid';
        const url = new URL(value, base);
        return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback;
    } catch {
        return fallback;
    }
}
