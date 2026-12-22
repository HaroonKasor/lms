import { redactAuditDetails } from '@/lib/server/admin-audit';

describe('audit detail redaction', () => {
    test('redacts secret-like keys recursively, including nested arrays', () => {
        expect(redactAuditDetails({ token: 'abc', nested: { password: 'p', okay: 'yes' }, list: [{ authorization: 'Bearer x' }] })).toEqual({ token: '[REDACTED]', nested: { password: '[REDACTED]', okay: 'yes' }, list: [{ authorization: '[REDACTED]' }] });
    });

    test('redacts token-shaped string values even with an ordinary key', () => {
        expect(redactAuditDetails({ note: 'Authorization: Bearer private-value', normal: 'safe value' })).toEqual({ note: '[REDACTED]', normal: 'safe value' });
    });
});
