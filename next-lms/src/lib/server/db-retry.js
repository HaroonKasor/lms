// Bounded retries for InnoDB serialization failures (QA round 2 F3/F8).
export const PROGRESS_BUSY_MESSAGE = 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่';

// Use the same FIFO and deadline as lesson-package progress. Keep one map
// across route modules in this process and let database locks cover other processes.
const progressQueues = globalThis.__learningProgressWriteQueues ??= new Map();
const PROGRESS_QUEUE_WAIT_MS = 2000;
const QUIZ_SLOT_WAIT_MS = 8000;

function progressBusy() {
    return Object.assign(new Error(PROGRESS_BUSY_MESSAGE), { code: 'PROGRESS_BUSY' });
}

const poolSize = process.env.DB_POOL_SIZE?.trim() ?? '';
export const DB_POOL_SIZE = /^-?\d+$/.test(poolSize) ? Math.min(50, Math.max(5, Number(poolSize))) : 10;
const quizWriteLimit = Math.floor(DB_POOL_SIZE / 2);
const quizReadLimit = Math.ceil((DB_POOL_SIZE - quizWriteLimit) / 2);
// Leave connections available for authentication and requests outside this flow.
const quizWriteSlots = globalThis.__quizAttemptWriteSlots ??= { active: 0, waiting: new Set() };
const quizReadSlots = globalThis.__quizAttemptReadSlots ??= { active: 0, waiting: new Set() };

export function withQuizWriteSlot(work) {
    return withQuizSlot(quizWriteSlots, quizWriteLimit, work);
}

export function withQuizReadSlot(work) {
    return withQuizSlot(quizReadSlots, quizReadLimit, work);
}

async function withQuizSlot(slots, limit, work) {
    const { waiting } = slots;
    if (slots.active < limit) {
        slots.active += 1;
    } else {
        await new Promise((resolve, reject) => {
            const admit = () => {
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(() => {
                waiting.delete(admit);
                reject(progressBusy());
            }, QUIZ_SLOT_WAIT_MS);
            waiting.add(admit);
        });
    }

    try {
        return await work();
    } finally {
        const next = waiting.values().next().value;
        if (next) {
            waiting.delete(next);
            next();
        } else {
            slots.active -= 1;
        }
    }
}

export async function withProgressWriteQueue(key, work, waitMs = PROGRESS_QUEUE_WAIT_MS) {
    const previous = progressQueues.get(key) || Promise.resolve();
    let release;
    const turn = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => turn);
    progressQueues.set(key, tail);
    try {
        let timer;
        try {
            await Promise.race([previous, new Promise((_, reject) => {
                timer = setTimeout(() => {
                    reject(progressBusy());
                }, waitMs);
            })]);
        } finally {
            clearTimeout(timer);
        }
        return await work();
    } finally {
        release();
        void tail.then(() => {
            if (progressQueues.get(key) === tail) progressQueues.delete(key);
        });
    }
}

/** P2034 (Prisma write conflict / deadlock) or a MySQL deadlock / lock-wait error. */
export function isRetryableTransactionError(error) {
    if (isProgressDatabaseUnavailable(error)) return false;
    if (error?.code === 'P2034') return true;
    const text = `${error?.message || ''} ${error?.meta?.code || ''} ${error?.cause?.code || ''}`;
    return /deadlock|lock wait timeout|\b1213\b|\b1205\b|ER_LOCK_DEADLOCK|ER_LOCK_WAIT_TIMEOUT/i.test(text);
}

/** The progress rows have one logical key each, including lesson_progress's composite primary key. */
export function isRetryableProgressError(error) {
    if (isRetryableTransactionError(error) || error?.code === 'PROGRESS_BUSY') return true;
    if (error?.code !== 'P2002') return false;
    const constraint = error.meta?.driverAdapterError?.cause?.constraint;
    const target = `${error.meta?.target || ''} ${error.meta?.constraint || ''} ${error.meta?.constraintName || ''} ${constraint?.index || ''} ${constraint?.fields || ''} ${error.message || ''}`;
    return /uq_learning_progress_enrollment_section|uq_certificates_enrollment|uq_certificate_requests_enrollment/i.test(target)
        || (['Certificate', 'CertificateRequest'].includes(error.meta?.modelName) && /enrollment_?id/i.test(target))
        || (error.meta?.modelName === 'LearningProgress' && /enrollment_?id.*section_?id/i.test(target))
        || (error.meta?.modelName === 'LessonProgress' && /PRIMARY|user_?id.*package_?id/i.test(target));
}

export function isProgressContentionError(error) {
    return isRetryableProgressError(error);
}

/** Only explicit Prisma deadlines and pool exhaustion imply temporary unavailability. */
export function isProgressDatabaseUnavailable(error) {
    return error?.code === 'P2024' || (error?.code === 'P2028'
        && /unable to start a transaction in the given time|transaction expired|expired transaction|transaction timeout/i.test(error.meta?.error || error.message || ''));
}

/**
 * Runs `work` up to `attempts` times while it fails with a retryable
 * transaction error (short, jittered back-off). Other errors, and the last
 * retryable one, are rethrown for the caller to map to a coded response.
 */
export async function withDeadlockRetry(work, { attempts = 3, isRetryable = isRetryableTransactionError, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            return await work(attempt);
        } catch (error) {
            lastError = error;
            if (!isRetryable(error) || attempt === attempts) throw error;
            await sleep(20 * attempt + Math.floor(Math.random() * 30));
        }
    }
    throw lastError;
}
