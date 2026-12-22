const IDENTITY_KEY = /user|email|actor|identity|ip|agent/i;

export function withoutReportIdentity(value) {
    if (Array.isArray(value)) return value.map(withoutReportIdentity);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !IDENTITY_KEY.test(key))
        .map(([key, item]) => [key, withoutReportIdentity(item)]));
}
