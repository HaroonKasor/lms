const MAX_BUCKETS = 10000;
const CLEANUP_INTERVAL_MS = 30 * 1000;
const generalLimits = { buckets: new Map(), lastCleanupAt: 0 };
const loginIpLimits = { buckets: new Map(), lastCleanupAt: 0 };
const loginAccountLimits = { buckets: new Map(), lastCleanupAt: 0 };
const resetLimits = { buckets: new Map(), lastCleanupAt: 0 };

function tableFor(key) {
    if (key.startsWith('login-ip:') || key.startsWith('api:/api/auth/login:')) return loginIpLimits;
    if (key.startsWith('login:')) return loginAccountLimits;
    if (/^(?:api:\/api\/auth\/)?(?:forgot-password|reset-password):/.test(key)) return resetLimits;
    return generalLimits;
}

function cleanupExpired(table, nowMs) {
    if (nowMs - table.lastCleanupAt < CLEANUP_INTERVAL_MS) return;
    table.lastCleanupAt = nowMs;
    for (const [key, bucket] of table.buckets) {
        if (bucket.expiresAt <= nowMs) table.buckets.delete(key);
    }
}

export function takeRateLimitToken({
    key,
    windowMs = 10 * 60 * 1000,
    maxAttempts = 10,
    nowMs = Date.now(),
    refundable = false,
} = {}) {
    const safeKey = String(key || '').trim();
    if (!safeKey) {
        return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
    }

    const table = tableFor(safeKey);
    cleanupExpired(table, nowMs);
    const { buckets } = table;
    let bucket = buckets.get(safeKey);
    // Move each accessed bucket to the end of the insertion-ordered map.
    // At capacity, evict the least recently used identity in constant time.
    // Identity churn can reset an evicted counter, but cannot lock out newcomers.
    if (bucket) {
        buckets.delete(safeKey);
    } else if (buckets.size >= MAX_BUCKETS) {
        buckets.delete(buckets.keys().next().value);
    }
    if (!bucket || bucket.expiresAt <= nowMs) {
        bucket = { count: 0, expiresAt: nowMs + windowMs };
    }
    buckets.set(safeKey, bucket);
    if (bucket.count >= maxAttempts) {
        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: Math.max(1, Math.ceil((bucket.expiresAt - nowMs) / 1000)),
        };
    }

    bucket.count += 1;
    const result = {
        allowed: true,
        remaining: Math.max(0, maxAttempts - bucket.count),
        retryAfterSeconds: 0,
    };
    if (refundable) {
        let refunded = false;
        result.refund = () => {
            if (refunded || buckets.get(safeKey) !== bucket) return;
            refunded = true;
            bucket.count -= 1;
            if (bucket.count === 0) buckets.delete(safeKey);
        };
    }
    return result;
}

export function clearRateLimitKey(key) {
    const safeKey = String(key || '').trim();
    if (!safeKey) return;
    tableFor(safeKey).buckets.delete(safeKey);
}
