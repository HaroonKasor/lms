import { MAX_COVER_IMAGE_BYTES, validateCoverUpload } from './cover';

describe('course cover upload validation', () => {
    test('rejects an over-limit cover before reading its bytes', () => {
        expect(() => validateCoverUpload({
            size: MAX_COVER_IMAGE_BYTES + 1,
            type: 'image/png',
        })).toThrow('4 MB');
    });

    test('accepts a WebP cover within the size limit', () => {
        expect(validateCoverUpload({ size: 12, type: 'image/webp' })).toBe('.webp');
    });
});
