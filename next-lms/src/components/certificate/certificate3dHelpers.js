export const MAX_TILT_DEG = 10;
export const REST_ROTATION_Y_DEG = -12;
export const REST_ROTATION_X_DEG = 6;

// Texture size matches the Figma front (1520 x 1074).
export const TEXTURE_WIDTH = 1520;
export const TEXTURE_HEIGHT = 1074;

export function clampTilt(deg, max = MAX_TILT_DEG) {
    const value = Number(deg);
    if (!Number.isFinite(value)) return 0;
    return Math.max(-max, Math.min(max, value));
}

/**
 * Decide whether to show the static image instead of the 3D scene.
 * Any missing signal is treated as "unknown" and does not force the fallback.
 */
export function shouldUseStaticFallback({
    prefersReducedMotion = false,
    hasWebGL = true,
    hardwareConcurrency,
    deviceMemory,
} = {}) {
    if (prefersReducedMotion) return true;
    if (!hasWebGL) return true;
    if (typeof hardwareConcurrency === 'number' && hardwareConcurrency <= 4) return true;
    if (typeof deviceMemory === 'number' && deviceMemory <= 4) return true;
    return false;
}

/** Pure layout for the certificate back, in texture pixels. */
export function getBackLayout(width = TEXTURE_WIDTH, height = TEXTURE_HEIGHT) {
    const cx = width / 2;
    const qrSize = Math.round(height * 0.5);
    const qrTop = Math.round(height * 0.2);
    return {
        border: { inset: Math.round(width * 0.022), radius: 18 },
        mark: { cx, cy: Math.round(height * 0.115), size: Math.round(height * 0.06) },
        qr: { x: Math.round(cx - qrSize / 2), y: qrTop, size: qrSize },
        scanLabel: { x: cx, y: Math.round(height * 0.79), fontSize: Math.round(height * 0.05) },
        code: { x: cx, y: Math.round(height * 0.865), fontSize: Math.round(height * 0.04) },
        issuedAt: { x: cx, y: Math.round(height * 0.925), fontSize: Math.round(height * 0.03) },
    };
}
