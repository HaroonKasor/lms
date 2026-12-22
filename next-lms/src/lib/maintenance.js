const DEFAULT_RETRY_AFTER_SECONDS = 60 * 60;

export function isMaintenanceModeEnabled() {
    return ['1', 'true', 'yes'].includes(String(process.env.MAINTENANCE_MODE || '').trim().toLowerCase());
}

export function maintenanceUntil() {
    const value = String(process.env.MAINTENANCE_UNTIL || '').trim();
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function maintenanceRetryAfterSeconds(now = Date.now()) {
    const until = maintenanceUntil();
    if (!until) return DEFAULT_RETRY_AFTER_SECONDS;
    return Math.max(1, Math.ceil((new Date(until).getTime() - now) / 1000));
}

// Only real public static files (QA round 2 F11): a dotted id such as
// /api/courses/53.0 or /courses/53.0 is not an asset, and nothing under /api is.
const STATIC_ASSET = /\/[^/]+\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|woff2?|ttf|eot|otf|txt|xml|webmanifest)$/i;

export function isStaticAssetPath(path) {
    return !path.startsWith('/api/') && path !== '/api' && STATIC_ASSET.test(path);
}

export function isMaintenanceExemptPath(pathname) {
    const path = String(pathname || '');
    return path === '/maintenance'
        || path === '/login'
        || path === '/api/health'
        || path === '/api/auth/login'
        || path === '/api/auth/logout'
        || path === '/api/auth/me'
        || path === '/api/auth/touch'
        || path.startsWith('/_next/')
        || isStaticAssetPath(path);
}
