import {
    MAX_TILT_DEG,
    clampTilt,
    getBackLayout,
    shouldUseStaticFallback,
} from './certificate3dHelpers';

describe('clampTilt', () => {
    it('passes values inside the range through', () => {
        expect(clampTilt(4.5)).toBe(4.5);
        expect(clampTilt(-9.9)).toBe(-9.9);
    });
    it('clamps to +-10 degrees', () => {
        expect(MAX_TILT_DEG).toBe(10);
        expect(clampTilt(25)).toBe(10);
        expect(clampTilt(-300)).toBe(-10);
    });
    it('returns 0 for non-finite input', () => {
        expect(clampTilt(NaN)).toBe(0);
        expect(clampTilt(undefined)).toBe(0);
    });
});

describe('shouldUseStaticFallback', () => {
    const capable = { prefersReducedMotion: false, hasWebGL: true, hardwareConcurrency: 8, deviceMemory: 8 };

    it('uses 3D on a capable device', () => {
        expect(shouldUseStaticFallback(capable)).toBe(false);
    });
    it('falls back for reduced motion', () => {
        expect(shouldUseStaticFallback({ ...capable, prefersReducedMotion: true })).toBe(true);
    });
    it('falls back without WebGL', () => {
        expect(shouldUseStaticFallback({ ...capable, hasWebGL: false })).toBe(true);
    });
    it('falls back at 4 cores or fewer, not at 5', () => {
        expect(shouldUseStaticFallback({ ...capable, hardwareConcurrency: 4 })).toBe(true);
        expect(shouldUseStaticFallback({ ...capable, hardwareConcurrency: 5 })).toBe(false);
    });
    it('falls back at 4 GB or less, not at 8', () => {
        expect(shouldUseStaticFallback({ ...capable, deviceMemory: 4 })).toBe(true);
        expect(shouldUseStaticFallback({ ...capable, deviceMemory: 8 })).toBe(false);
    });
    it('ignores unknown signals (e.g. Safari has no deviceMemory)', () => {
        expect(shouldUseStaticFallback({ hasWebGL: true })).toBe(false);
    });
});

describe('getBackLayout', () => {
    const layout = getBackLayout(1520, 1074);

    it('centres the QR code and keeps it between the mark and the labels', () => {
        expect(Math.abs(layout.qr.x + layout.qr.size / 2 - 760)).toBeLessThanOrEqual(1);
        expect(layout.qr.y).toBeGreaterThan(layout.mark.cy);
        expect(layout.qr.y + layout.qr.size).toBeLessThan(layout.scanLabel.y - layout.scanLabel.fontSize);
    });
    it('stacks scan label, code and date top to bottom inside the card', () => {
        expect(layout.scanLabel.y).toBeLessThan(layout.code.y);
        expect(layout.code.y).toBeLessThan(layout.issuedAt.y);
        expect(layout.issuedAt.y).toBeLessThan(1074);
    });
    it('scales with the texture size', () => {
        const half = getBackLayout(760, 537);
        expect(half.qr.size).toBe(Math.round(layout.qr.size / 2));
    });
});
