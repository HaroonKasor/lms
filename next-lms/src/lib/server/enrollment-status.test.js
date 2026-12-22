/** @jest-environment node */
import { resolveLegacyStatus, toLegacyStatus } from './enrollment-status';

describe('enrolment status → legacy status', () => {
    test.each([
        ['rejected', 'REJECTED'],
        ['suspended', 'SUSPENDED'],
        ['pending', 'PENDING'],
        ['cancelled', 'CANCELLED'],
        ['dropped', 'FAILED'],
        ['completed', 'COMPLETED'],
    ])('%s → %s', (dbStatus, legacy) => {
        expect(resolveLegacyStatus({ status: dbStatus, progressPercent: 40, startedAt: new Date() })).toBe(legacy);
    });

    test('rejected and suspended never read as APPROVED or LEARNING, whatever the progress', () => {
        for (const status of ['rejected', 'suspended']) {
            for (const progress of [0, 50, 100]) {
                expect(['APPROVED', 'LEARNING']).not.toContain(resolveLegacyStatus({ status, progressPercent: progress, startedAt: new Date() }));
            }
        }
    });

    test('in_progress and enrolled keep their existing mapping', () => {
        expect(resolveLegacyStatus({ status: 'in_progress', progressPercent: 0 })).toBe('APPROVED');
        expect(resolveLegacyStatus({ status: 'in_progress', progressPercent: 10 })).toBe('LEARNING');
        expect(resolveLegacyStatus({ status: 'enrolled', courseId: 4 }, { 4: false })).toBe('PENDING');
        expect(resolveLegacyStatus({ status: 'enrolled', courseId: 4 }, { 4: true })).toBe('APPROVED');
    });

    test('toLegacyStatus accepts upper-case legacy values unchanged', () => {
        for (const value of ['REJECTED', 'SUSPENDED', 'PENDING', 'APPROVED']) expect(toLegacyStatus(value)).toBe(value);
    });
});
