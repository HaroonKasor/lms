// Course cover URLs (4b item 3). Uploaded covers live in private storage
// (storage/course-covers/<org>/<uuid>.<ext>) and are served by
// GET /api/course-covers/<org>/<file>; bundled demo covers are under /images.

export const STORED_COVER = /^storage\/course-covers\/(\d{1,15})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp))$/;
const BUNDLED_COVER = /^\/images\/[A-Za-z0-9/_-]+\.(?:png|jpe?g|webp)$/;

/** The URL a browser can load for a stored cover path, or null. */
export function coverUrlFor(coverImagePath) {
    const value = String(coverImagePath || '').trim();
    if (!value) return null;
    const stored = value.match(STORED_COVER);
    if (stored) return `/api/course-covers/${stored[1]}/${stored[2]}`;
    if (BUNDLED_COVER.test(value) && !value.includes('..')) return value;
    return null;
}

/** Image type from the first bytes; null when it is not PNG, JPEG or WebP. */
export function sniffImageType(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
    return null;
}
