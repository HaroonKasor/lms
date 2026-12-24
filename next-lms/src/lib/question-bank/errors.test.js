/** @jest-environment node */
import { respondQbError } from './errors';

test.each([
    [{ code: 'P2024', message: 'private fixture' }, 503, 'SERVICE_UNAVAILABLE'],
    [{ code: 'P2028', message: 'Transaction expired: private fixture' }, 503, 'SERVICE_UNAVAILABLE'],
    [{ code: 'P2028', message: 'Unknown transaction: private fixture' }, 500, 'INTERNAL_ERROR'],
    [{ code: 'P2028', message: 'Lock wait timeout: private fixture' }, 409, 'PROGRESS_BUSY'],
])('quiz attempts log only safe metadata before responding to %j', async (error, status, code) => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = respondQbError(error, 'quiz-attempts');
        expect(response.status).toBe(status);
        expect((await response.json()).error.code).toBe(code);
        if (status === 503) expect(response.headers.get('Retry-After')).toBe('1');
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][1]).toMatchObject({ code: error.code });
        expect(JSON.stringify(log.mock.calls)).not.toContain('private fixture');
    } finally {
        log.mockRestore();
    }
});
