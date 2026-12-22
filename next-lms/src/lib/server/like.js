/**
 * Prisma `contains` builds `LIKE '%<value>%'` without escaping, so a user's
 * `%` or `_` acted as a wildcard (QA round 2 F13). Escape them (and the
 * escape character itself) so search terms are literal. MySQL's default
 * LIKE escape character is the backslash.
 */
export function likeLiteral(value) {
    return String(value ?? '').replace(/[\\%_]/g, (char) => `\\${char}`);
}
