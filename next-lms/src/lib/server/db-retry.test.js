/** @jest-environment node */
import { isProgressContentionError, isRetryableProgressError, isProgressDatabaseUnavailable, withDeadlockRetry, withQuizWriteSlot, DB_POOL_SIZE, PROGRESS_BUSY_MESSAGE } from './db-retry';

test.each([
    { code: 'P2034' }, { code: 'P2010', meta: { code: '1205' } },
    { code: 'P2002', meta: { target: 'uq_certificates_enrollment' } },
])('recognizes retryable row conflicts %j', (error) => {
    expect(isProgressContentionError(error)).toBe(true);
});

test.each([
    { code: 'P2024' }, { code: 'P2028', meta: { error: 'Unable to start a transaction in the given time.' } },
])('classifies %j as unavailable without retrying the transaction', async (error) => {
    const work = jest.fn().mockRejectedValue(error);
    await expect(withDeadlockRetry(work, { isRetryable: isRetryableProgressError })).rejects.toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
    expect(isProgressContentionError(error)).toBe(false);
    expect(isProgressDatabaseUnavailable(error)).toBe(true);
});

test('an unexpected P2028 is neither row contention nor a recognized deadline', () => {
    const error = { code: 'P2028', message: 'Transaction not found' };
    expect(isProgressContentionError(error)).toBe(false);
    expect(isProgressDatabaseUnavailable(error)).toBe(false);
});


test('quiz write slots reserve pool headroom, expire waiting work, and release on failure', async () => {
    jest.useFakeTimers();
    const limit = Math.floor(DB_POOL_SIZE / 2);
    const holders = Array.from({ length: limit }, () => Promise.withResolvers());
    const active = holders.map(({ promise }) => withQuizWriteSlot(() => promise));
    const failed = expect(active[0]).rejects.toThrow('fixture failed');
    try {
        const abandoned = jest.fn();
        const expired = expect(withQuizWriteSlot(abandoned)).rejects.toMatchObject({
            code: 'PROGRESS_BUSY', message: PROGRESS_BUSY_MESSAGE,
        });
        await jest.advanceTimersByTimeAsync(8000);
        await expired;
        expect(abandoned).not.toHaveBeenCalled();

        const first = jest.fn(async () => 'first');
        const second = jest.fn(async () => 'second');
        const firstWaiting = withQuizWriteSlot(first);
        const secondWaiting = withQuizWriteSlot(second);
        expect(first).not.toHaveBeenCalled();
        expect(second).not.toHaveBeenCalled();

        holders[0].reject(new Error('fixture failed'));
        await failed;
        await expect(firstWaiting).resolves.toBe('first');
        await expect(secondWaiting).resolves.toBe('second');
        expect(first.mock.invocationCallOrder[0]).toBeLessThan(second.mock.invocationCallOrder[0]);
        expect(abandoned).not.toHaveBeenCalled();
    } finally {
        holders.forEach(({ resolve }) => resolve());
        await Promise.allSettled(active);
        jest.useRealTimers();
    }
});
