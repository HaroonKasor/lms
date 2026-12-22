import path from 'path';
import { authoringError } from './rules';

export const MAX_COVER_IMAGE_BYTES = 4 * 1024 * 1024;
const COVER_IMAGE_TYPES = new Map([
    ['image/png', '.png'],
    ['image/jpeg', '.jpg'],
    ['image/webp', '.webp'],
]);

/** Validates a cover before its bytes are read into memory. */
export function validateCoverUpload(file) {
    if (!file || typeof file === 'string') {
        throw authoringError('COVER_IMAGE_REQUIRED', 'Choose a cover image.', 'coverImage');
    }
    if (Number(file.size) > MAX_COVER_IMAGE_BYTES) {
        throw authoringError('COVER_IMAGE_TOO_LARGE', 'Cover image must be 4 MB or smaller.', 'coverImage');
    }
    const extension = COVER_IMAGE_TYPES.get(String(file.type || '').toLowerCase());
    if (!extension) {
        throw authoringError('INVALID_COVER_IMAGE', 'Cover image must be PNG, JPG, or WebP.', 'coverImage');
    }
    return extension;
}

/** Resolves a private, non-public filesystem location for a newly uploaded cover. */
export function getCoverImageStoragePath(organizationId, filename) {
    const root = path.resolve(process.cwd(), 'storage', 'course-covers');
    const organizationDir = path.resolve(root, String(organizationId));
    const target = path.resolve(organizationDir, filename);
    if (!target.startsWith(`${organizationDir}${path.sep}`)) {
        throw authoringError('INVALID_COVER_IMAGE', 'Cover image path is invalid.', 'coverImage');
    }
    return { root, organizationDir, target };
}
