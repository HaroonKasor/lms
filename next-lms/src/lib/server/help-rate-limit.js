import { getRequestIp } from '@/lib/server/auth';
import { takeRateLimitToken } from '@/lib/server/rate-limit';
import { codedError } from '@/lib/server/api-errors';

export function limitHelp(request) {
    const rate = takeRateLimitToken({ key: `help:${getRequestIp(request)}`, windowMs: 10 * 60 * 1000, maxAttempts: 120 });
    return rate.allowed ? null : codedError(429, 'RATE_LIMITED', 'Too many requests.', null, { 'Retry-After': String(rate.retryAfterSeconds) });
}
