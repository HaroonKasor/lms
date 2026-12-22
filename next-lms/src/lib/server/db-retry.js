// Bounded retries for InnoDB serialization failures (QA round 2 F3/F8).

/** P2034 (Prisma write conflict / deadlock) or a MySQL deadlock / lock-wait error. */
export function isRetryableTransactionError(error) {
    if (error?.code === 'P2034') return true;
    const text = `${error?.message || ''} ${error?.meta?.code || ''} ${error?.cause?.code || ''}`;
    return /deadlock|lock wait timeout|\b1213\b|\b1205\b|ER_LOCK_DEADLOCK|ER_LOCK_WAIT_TIMEOUT/i.test(text);
}

/**
 * Runs `work` up to `attempts` times while it fails with a retryable
 * transaction error (short, jittered back-off). Other errors, and the last
 * retryable one, are rethrown for the caller to map to a coded response.
 */
export async function withDeadlockRetry(work, { attempts = 3, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            return await work(attempt);
        } catch (error) {
            lastError = error;
            if (!isRetryableTransactionError(error) || attempt === attempts) throw error;
            await sleep(20 * attempt + Math.floor(Math.random() * 30));
        }
    }
    throw lastError;
}
